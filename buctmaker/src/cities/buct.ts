import { localized as l } from "./types";
import type { CityPack } from "./types";
// Ascending published floor area, not site area. Project-level estimates and sources: notes/merge-size-order.md.
export const buct: CityPack = { id:"buct", country:l("China","中国","中國"), name:l("BUCT","北化","北化"), nativeName:"叠个北化", subtitle:l("Eleven landmarks.","十一处地标。","十一處地標。"), palette:{accent:"#36594b",ground:"#b7d584",roof:"#7c7f88",background:"#f6f3e9"}, buildings:[
  { value: 2, model: "buct-track", name: l("Covered Sports Ground","风雨操场","風雨操場") },
  { value: 4, model: "buct-main-teaching", name: l("Main Teaching Building","主教学楼","主教學樓") },
  { value: 8, model: "buct-yifu-library", name: l("Yifu Library","逸夫图书馆","逸夫圖書館") },
  { value: 16, model: "buct-zizhu-dining", name: l("Zizhu Dining Hall","紫竹餐厅","紫竹餐廳") },
  { value: 32, model: "buct-activities", name: l("Student Activity Center","大活","大活") },
  { value: 64, model: "buct-gym", name: l("Gymnasium","体育馆","體育館") },
  { value: 128, model: "buct-teaching-two", name: l("Second Teaching Building","第二教学楼","第二教學樓") },
  { value: 256, model: "buct-teaching-one", name: l("First Teaching Building","第一教学楼","第一教學樓") },
  { value: 512, model: "buct-technology", name: l("Science and Technology Building","科技大厦","科技大廈") },
  { value: 1024, model: "buct-advanced-innovation", name: l("Advanced Innovation Center","高精尖大厦","高精尖大廈") },
  { value: 2048, model: "buct-changping-library", name: l("Changping Library","昌平图书馆","昌平圖書館") },
] };
export function modelAt(tier: number): string {
  return buct.buildings[Math.min(10, Math.log2(tier)-1)].model;
}
export function tierOf(model: string): number {
  const building = buct.buildings.find(b => b.model === 'buct-'+model);
  if(!building) throw new Error('Unknown BUCT landmark: '+model);
  return building.value;
}
