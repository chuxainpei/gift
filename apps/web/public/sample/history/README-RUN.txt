给小满的一封像素来信  (story letter-for-xiaoman, artifact d299dff230c8582c)

Static web game. Browsers block fetch() on file://, so serve this folder over HTTP:

  python3 -m http.server 8000        # then open http://localhost:8000/

All URLs are relative: the folder works at a domain root or under any sub-path.
Progress is saved in localStorage; controls: WASD/arrows + E (desktop), on-screen D-pad + E (touch).
