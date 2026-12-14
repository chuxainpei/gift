import {useLayoutEffect, useEffect, useRef, useState } from "react";
import { cities } from "../cities/packs";
import { buildingForValue, type Building, type Locale } from "../cities/types";
import {
  continueRun,
  move,
  undo,
  VALUES,
  type Direction,
  type Movement,
  type MoveMode,
} from "./engine";
import { freshCity, type Save } from "./storage";
import type { GameRepository } from "./repository";
import { messages } from "../i18n";
import { keyboardDirection, normalizeRotation } from "./boardRotation";
const EMPTY_EVENTS: Movement[] = [];
/**
 * Undo is enabled on this edition. The engine records the
 * snapshot and maintains the original save compatibility.
 */
export const UNDO_ENABLED: boolean = true;
export type GameModalState =
  "help" | "restart" | "history" | "settings" | Building | null;
/** A move style waiting on the restart prompt, plus where to return on cancel. */
interface PendingMode {
  mode: MoveMode;
  returnTo: GameModalState;
}
/**
 * Game state shared by every layout (desktop page, mobile pages). Layout-specific
 * UI state such as the active page stays in the layout component so a viewport
 * change never loses the run, an open dialog, or the pending animation.
 */
export function useGame(initial: Save, repository: GameRepository) {
  const [save, setSave] = useState(initial),
    [modal, setRawModal] = useState<GameModalState>(null),
    [pending, setPending] = useState<PendingMode | null>(null),
    [events, setEvents] = useState<Movement[]>(EMPTY_EVENTS);
  const [stored, setStored] = useState<boolean | null>(null),
    [announcement, setAnnouncement] = useState(""),
    [reduced, setReduced] = useState(
      () => matchMedia("(prefers-reduced-motion: reduce)").matches,
    );
  const delayed=useRef<number|undefined>(undefined);
  function unqueue(){window.clearTimeout(delayed.current);delayed.current=undefined}
  useEffect(()=>{window.addEventListener('blur',unqueue);return()=>{window.removeEventListener('blur',unqueue);unqueue()}},[]);
  const busyUntil = useRef(0),
    latest = useRef(save);
  latest.current = save;
  const city = cities.find((c) => c.id === save.city)!,
    current = save.cities[city.id],
    locale = save.locale,
    t = messages[locale],
    showLabels = save.showLabels ?? true,
    moveMode: MoveMode = save.moveMode ?? "slide",
    boardRotationStep = save.boardRotationStep ?? 0;
  const highest = Math.max(...current.discovered),
    highestIndex = Math.max(
      0,
      city.buildings.findIndex((b) => b.value === highest),
    );
  const next = city.buildings.find((b) => b.value > highest);
  const challengeValue =
    current.run.hasWon || current.run.board.some((v) => v >= 2048)
      ? Math.max(2048, ...current.run.board) * 2
      : null;
  useEffect(() => {
    let active = true;
    setStored(null);
    repository
      .save(save)
      .then(() => {
        if (active) setStored(true);
      })
      .catch(() => {
        if (active) setStored(false);
      });
    document.documentElement.lang = save.locale;
    return () => {
      active = false;
    };
  }, [save, repository]);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const listener = () => setReduced(query.matches);
    query.addEventListener("change", listener);
    return () => query.removeEventListener("change", listener);
  }, []);
  function changeCity(id: string) {
    unqueue();busyUntil.current = 0;
    setEvents(EMPTY_EVENTS);
    setAnnouncement("");
    setSave((prev) => ({
      ...prev,
      city: id,
      cities: { ...prev.cities, [id]: prev.cities[id] ?? freshCity() },
    }));
  }
  function setLocale(next: Locale) {
    setSave((prev) => ({ ...prev, locale: next }));
  }
  /**
   * Every dialog exit funnels through here, so the Cancel button, the close
   * icon, Escape and a backdrop click all abandon a pending move style and
   * return to wherever the toggle was flipped.
   */
  function setModal(next: GameModalState) {
    unqueue();
    if (pending && next === null) {
      setRawModal(pending.returnTo);
      setPending(null);
      return;
    }
    if (next !== "restart") setPending(null);
    setRawModal(next);
  }
  function setMoveMode(next: MoveMode) {
    const before = latest.current,
      entry = before.cities[before.city];
    if ((before.moveMode ?? "slide") === next) return;
    // An untouched or finished run has no score to protect, so switch straight away.
    if (entry.session.moves === 0 || entry.run.status !== "playing") {
      unqueue();busyUntil.current = 0;
      setEvents(EMPTY_EVENTS);
      setSave((prev) => ({ ...prev, moveMode: next }));
      return;
    }
    // A score belongs to one ruleset: confirm a fresh city before switching.
    setPending({ mode: next, returnTo: modal });
    setRawModal("restart");
  }
  function toggleLabels() {
    // Re-rendering the board replays pending events, so drop them first.
    setEvents(EMPTY_EVENTS);
    setSave((prev) => ({ ...prev, showLabels: !(prev.showLabels ?? true) }));
  }
  function rotateBoard(delta: -1 | 1) {
    unqueue();
    // View-only: preserve events so an in-flight merge can finish normally.
    setSave((prev) => ({
      ...prev,
      boardRotationStep: normalizeRotation(
        (prev.boardRotationStep ?? 0) + delta,
      ),
    }));
  }
  function play(direction: Direction) {
    if(modal)return;
    const wait=busyUntil.current-performance.now();
    unqueue();
    if(wait>0){delayed.current=window.setTimeout(()=>play(direction),Math.ceil(wait));return}
    const before = latest.current,
      entry = before.cities[before.city],
      // Read from the same snapshot as the run so a just-changed move style and
      // a queued move can never disagree.
      mode = before.moveMode ?? "slide",
      result = move(entry.run, direction, Math.random, mode);
    if (!result.changed) {
      setAnnouncement(t.noMove);
      return;
    }
    // A one-cell nudge travels less and needs many more inputs, so it unlocks sooner.
    busyUntil.current =
      performance.now() + (reduced ? 0 : result.events.some(m=>m.merged)? (mode==="step"?415:545) : (mode==="step"?235:365));
    setEvents(result.events);
    const discoveries = result.run.board.filter(
      (v) => VALUES.includes(v) && !entry.discovered.includes(v),
    );
    const updated = {
      ...before,
      cities: {
        ...before.cities,
        [before.city]: {
          run: result.run,
          session: {
            ...entry.session,
            moves: entry.session.moves + 1,
            undoMoves: entry.session.moves,
          },
          best: Math.max(entry.best, result.run.score),
          discovered: [
            ...new Set([
              ...entry.discovered,
              ...result.run.board.filter((v) => VALUES.includes(v)),
            ]),
          ],
        },
      },
    };
    latest.current = updated;
    setSave(updated);
    setAnnouncement(
      discoveries.length
        ? `${t.newDiscovery}: ${city.buildings.find((b) => b.value === Math.max(...discoveries))?.name[locale]}`
        : `${t.moved}. ${t.score}: ${result.run.score}`,
    );
  }
  /** Open a building's atlas card, e.g. from tapping its model on the board. */
  function inspect(value: number) {
    const building = buildingForValue(city, value);
    if (building) setModal(building);
  }
  function keepBuilding() {
    const before = latest.current;
    const entry = before.cities[before.city];
    const run = continueRun(entry.run);
    if (run === entry.run) return;
    const updated = {
      ...before,
      cities: { ...before.cities, [before.city]: { ...entry, run } },
    };
    latest.current = updated;
    unqueue();busyUntil.current = 0;
    setEvents(EMPTY_EVENTS);
    setSave(updated);
    setAnnouncement(t.continueBuilding);
  }
  function doUndo() {
    unqueue();busyUntil.current = 0;
    setEvents(EMPTY_EVENTS);
    setSave((prev) => ({
      ...prev,
      cities: {
        ...prev.cities,
        [prev.city]: {
          ...prev.cities[prev.city],
          run: undo(prev.cities[prev.city].run),
          session: {
            ...prev.cities[prev.city].session,
            moves:
              prev.cities[prev.city].session.undoMoves ??
              prev.cities[prev.city].session.moves,
            undoMoves: null,
          },
        },
      },
    }));
    setAnnouncement(t.undo);
  }
  function restart() {
    unqueue();busyUntil.current = 0;
    setEvents(EMPTY_EVENTS);
    setSave((prev) => {
      const fresh = freshCity(),
        old = prev.cities[prev.city];
      return {
        ...prev,
        ...(pending ? { moveMode: pending.mode } : {}),
        cities: {
          ...prev.cities,
          [prev.city]: {
            ...fresh,
            best: old.best,
            discovered: [...new Set([...old.discovered, ...fresh.discovered])],
          },
        },
      };
    });
    setPending(null);
    // Close outright: the pending style was applied, so do not bounce back.
    setRawModal(null);
    setAnnouncement("");
  }
  return {
    save,
    city,
    current,
    locale,
    t,
    challengeValue,
    keepBuilding,
    highest,
    highestIndex,
    next,
    modal,
    setModal,
    events,
    stored,
    announcement,
    reduced,
    setReduced,
    showLabels,
    toggleLabels,
    moveMode,
    setMoveMode,
    pendingMode: pending?.mode ?? null,
    boardRotationStep,
    rotateBoard,
    changeCity,
    setLocale,
    play,
    inspect,
    doUndo,
    restart,
  };
}
export type GameController = ReturnType<typeof useGame>;
/** Arrow / WASD moves. `enabled` is false while another page or a dialog is open. */
export function useArrowKeys(
  enabled: boolean,
  play: (d: Direction) => void,
  rotationStep = 0,
) {
  useLayoutEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inCitySwitch = Boolean(target?.closest(".city-switch"));
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        target?.closest(
          'select,input,textarea,dialog,[contenteditable="true"]',
        ) ||
        (inCitySwitch &&
          ["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
      )
        return;
      const dirs: Record<string, Direction> = {
        ArrowUp: "up",
        w: "up",
        W: "up",
        ArrowDown: "down",
        s: "down",
        S: "down",
        ArrowLeft: "left",
        a: "left",
        A: "left",
        ArrowRight: "right",
        d: "right",
        D: "right",
      };
      // `code` keeps WASD usable when an IME or non-Latin keyboard layout
      // changes the character reported by `key`.
      const direction =
        dirs[e.key] ??
        (
          {
            ArrowUp: "up",
            ArrowDown: "down",
            ArrowLeft: "left",
            ArrowRight: "right",
            KeyW: "up",
            KeyA: "left",
            KeyS: "down",
            KeyD: "right",
          } as Record<string, Direction>
        )[e.code];
      if (direction && enabled) {
        e.preventDefault();
        play(keyboardDirection(direction, rotationStep));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
}


