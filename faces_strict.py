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
    if fw < w * 0.15: return None
    if y > h * 0.65: return None
    return (w, h, int(fw))
photos = json.load(open("data/photos.json", encoding="utf-8"))
keep = drop = 0
for path in sorted(glob.glob("data/photos/*.jpg")):
    info = check(path)
    pid = os.path.basename(path)[:-4]
    if info:
        keep += 1
        print(f"OK   {pid} {info[0]}x{info[1]} cara={info[2]}px")
    else:
        os.remove(path); drop += 1
        if str(photos.get(pid, {}).get("url", "")).startswith("data/photos/"):
            photos.pop(pid, None)
json.dump(photos, open("data/photos.json", "w", encoding="utf-8"))
print(f"conservadas={keep} descartadas={drop}")
