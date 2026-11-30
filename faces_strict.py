import cv2, glob, json, os
CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
def check(path):
    img = cv2.imread(path)
    if img is None: return None
    h, w = img.shape[:2]
    if w / max(h, 1) >= 2.4: return None
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    faces = CASCADE.detectMultiScale(gray, 1.08, 7, minSize=(int(w * 0.15), int(w * 0.15)))
    if len(faces) != 1: return None
    x, y, fw, fh = faces[0]
    if fw < w * 0.15 or y > h * 0.65: return None
    return (w, h, int(fw))
photos = json.load(open("data/photos.json", encoding="utf-8")) or {}
keep = drop = 0
present = set()
for path in sorted(glob.glob("data/photos/*.jpg")):
    info = check(path)
    pid = os.path.basename(path)[:-4]
    if info:
        keep += 1; present.add(pid)
        print(f"OK   {pid} {info[0]}x{info[1]} cara={info[2]}px")
    else:
        os.remove(path); drop += 1
clean = {}
for pid, val in photos.items():
    if pid in present:
        clean[pid] = val
    elif isinstance(val, dict) and not str(val.get("url", "")).startswith("data/photos/"):
        clean[pid] = val
json.dump(clean, open("data/photos.json", "w", encoding="utf-8"))
print(f"conservadas={keep} descartadas={drop} entradas={len(clean)}")
