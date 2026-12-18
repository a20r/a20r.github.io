"""Selects COCO instance polygons for non-hand silhouettes and writes them as text, one instance per line.

Usage: python3 -I coco_extract.py <coco/annotations dir> <coco_photos/list.tsv> <out dir>
Line format: image_id ann_id category_id is_person n_polys then, per polygon, n_points and x y pairs
relative to the instance box. Splits follow image ids so masks and photographs of one image stay together.
"""
import json
import os
import random
import sys

MIN_AREA = 4000
MIN_SIDE = 40
PERSON = 1
# A baseball glove is a hand shape, so it is not a fair non-hand example.
SKIP = {40}
TRAIN_OTHER = 70000
TRAIN_PERSON = 8000


def bucket(image_id):
    h = (image_id * 0x9E3779B1) & 0xFFFFFFFF
    return (h >> 8) % 100


def split_of(image_id, from_val, photo_ids):
    # Train2017 images are training data unless they are also in the photograph set.
    if not from_val and image_id not in photo_ids:
        return "train"
    b = bucket(image_id)
    return "train" if b < 60 else "val" if b < 72 else "test"


def whole_people(path):
    with open(path) as f:
        d = json.load(f)
    return {a["id"] for a in d["annotations"] if a.get("num_keypoints", 0) >= 13}


def usable(a):
    seg = a.get("segmentation")
    if a.get("iscrowd") or not isinstance(seg, list) or not seg:
        return False
    if a["category_id"] in SKIP or a["area"] < MIN_AREA:
        return False
    return a["bbox"][2] >= MIN_SIDE and a["bbox"][3] >= MIN_SIDE


def line(a):
    bx, by = a["bbox"][0], a["bbox"][1]
    polys = [p for p in a["segmentation"] if len(p) >= 6]
    out = [str(a["image_id"]), str(a["id"]), str(a["category_id"]), "1" if a["category_id"] == PERSON else "0", str(len(polys))]
    for p in polys:
        out.append(str(len(p) // 2))
        for k in range(0, len(p) - 1, 2):
            out.append("%.1f" % (p[k] - bx))
            out.append("%.1f" % (p[k + 1] - by))
    return " ".join(out)


def main():
    ann_dir, photo_list, out_dir = sys.argv[1:4]
    os.makedirs(out_dir, exist_ok=True)
    photo_ids = set()
    with open(photo_list) as f:
        next(f)
        for row in f:
            photo_ids.add(int(row.split("\t")[2]))
    rng = random.Random(2049)
    rows = {"train": [], "val": [], "test": []}
    for name, from_val in (("val2017", True), ("train2017", False)):
        people = whole_people(os.path.join(ann_dir, "person_keypoints_%s.json" % name))
        with open(os.path.join(ann_dir, "instances_%s.json" % name)) as f:
            anns = json.load(f)["annotations"]
        other, person = [], []
        for a in anns:
            if not usable(a):
                continue
            if a["category_id"] == PERSON:
                # Only people with most joints labelled: a lone arm or hand must not count as a non-hand.
                if a["id"] in people and a["area"] >= 2 * MIN_AREA:
                    person.append(a)
            else:
                other.append(a)
        del anns
        if not from_val:
            keep = [a for a in other if a["image_id"] in photo_ids]
            rest = [a for a in other if a["image_id"] not in photo_ids]
            rng.shuffle(rest)
            other = keep + rest[:TRAIN_OTHER]
            keep = [a for a in person if a["image_id"] in photo_ids]
            rest = [a for a in person if a["image_id"] not in photo_ids]
            rng.shuffle(rest)
            person = keep + rest[:TRAIN_PERSON]
        for a in other + person:
            rows[split_of(a["image_id"], from_val, photo_ids)].append(line(a))
        print(name, "other", len(other), "person", len(person))
    for s, r in rows.items():
        r.sort()
        with open(os.path.join(out_dir, "coco_%s.txt" % s), "w") as f:
            f.write("\n".join(r) + "\n")
        print(s, len(r), "instances,", sum(1 for x in r if x.split(" ", 4)[3] == "1"), "people")


if __name__ == "__main__":
    main()
