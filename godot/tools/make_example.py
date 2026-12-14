#!/usr/bin/env python3
"""Rebuild the original procedural sample, not a third-party game asset.

Requires Pillow only for rebuilding. Godot itself needs no Python or packages.
"""
import base64
import io
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw


def sheet():
    result = Image.new("RGBA", (192 * 8, 192))
    # Shoulder, elbow, hand, blade tip. Strong readable poses for timing tests.
    poses = [
        ((92, 86), (112, 100), (126, 88), (175, 49)),
        ((85, 85), (68, 71), (52, 62), (23, 19)),
        ((88, 82), (109, 57), (111, 34), (162, 16)),
        ((103, 87), (133, 88), (151, 80), (188, 76)),
        ((107, 90), (133, 117), (149, 132), (180, 164)),
        ((103, 89), (117, 114), (123, 130), (160, 172)),
        ((94, 85), (111, 102), (128, 104), (175, 74)),
        ((92, 86), (112, 100), (126, 88), (175, 49)),
    ]
    for index, (shoulder, elbow, hand, tip) in enumerate(poses):
        image = Image.new("RGBA", (192, 192))
        d = ImageDraw.Draw(image)
        lean = [-3, -11, -5, 10, 13, 9, 1, -3][index]
        hip = (92 + lean, 123)
        neck = (91 + lean, 70)
        # Rear leg, waist, front leg; silhouette is kept inside every slice.
        d.line([hip, (71, 146), (58, 173)], fill="#293f4b", width=14)
        d.line([hip, (114 + lean // 2, 147), (130, 173)], fill="#527a7c", width=15)
        d.line([(50, 174), (67, 174)], fill="#bed4c8", width=7)
        d.line([(123, 175), (142, 175)], fill="#bed4c8", width=7)
        d.polygon([(neck[0]-14, 80), (neck[0]+15, 79), (hip[0]+19, 119), (hip[0]-20, 124)], fill="#5eaaa0")
        d.polygon([(neck[0]-14, 83), (neck[0]-5, 85), (hip[0]+1, 120), (hip[0]-20, 124)], fill="#385d64")
        d.polygon([(hip[0]-20, 117), (hip[0]+19, 115), (hip[0]+26, 147), (hip[0]+5, 135), (hip[0]-21, 147)], fill="#35515b")
        d.line([(hip[0]-16, 117), (hip[0]+16, 116)], fill="#e4b77b", width=5)
        # Trailing scarf provides a visible direction cue across the attack.
        tail = [-37, -44, -45, -61, -69, -52, -39, -37][index]
        d.polygon([(neck[0], 71), (neck[0]-15, 72), (neck[0]+tail, 92), (neck[0]+tail+13, 73)], fill="#dc9271")
        d.ellipse((neck[0]-13, 43, neck[0]+13, 72), fill="#e9d7bb")
        d.polygon([(neck[0]-14, 57), (neck[0]-13, 45), (neck[0]-5, 39), (neck[0]+10, 42), (neck[0]+14, 52), (neck[0], 51)], fill="#23353e")
        d.line([(neck[0]+7, 58), (neck[0]+13, 58)], fill="#364c51", width=2)
        # Arm and sword are drawn after the torso so the contact pose stays clear.
        d.line([shoulder, elbow, hand], fill="#29434e", width=14)
        d.line([shoulder, elbow], fill="#78c5b3", width=10)
        d.ellipse((hand[0]-5, hand[1]-5, hand[0]+5, hand[1]+5), fill="#e9d7bb")
        dx, dy = tip[0]-hand[0], tip[1]-hand[1]
        length = max(1, math.hypot(dx, dy))
        ux, uy = dx / length, dy / length
        blade_start = (hand[0]+ux*10, hand[1]+uy*10)
        d.line([(hand[0]-ux*8, hand[1]-uy*8), blade_start], fill="#deb978", width=5)
        d.line([(blade_start[0]-uy*8, blade_start[1]+ux*8), (blade_start[0]+uy*8, blade_start[1]-ux*8)], fill="#e0b16d", width=4)
        d.polygon([(blade_start[0]-uy*4, blade_start[1]+ux*4), (tip[0],tip[1]), (blade_start[0]+uy*4,blade_start[1]-ux*4)], fill="#e3f4ea")
        d.line([blade_start,tip],fill="#97dbc7",width=2)
        result.alpha_composite(image, (index*192,0))
    return result


def build():
    png = io.BytesIO()
    sheet().save(png, format="PNG")
    asset = {"id":"sample-sheet", "name":"原创测试剑士.png", "mime":"image/png", "width":1536, "height":192, "dataUrl":"data:image/png;base64,"+base64.b64encode(png.getvalue()).decode()}
    clips = []
    for identifier, name, durations, damage in [
        ("sample-slash", "基础斩击 · 快攻慢收", [120,100,70,35,50,90,140,90], 14),
        ("sample-heavy", "蓄力重斩 · 强命中", [160,200,100,40,65,110,170,100], 28),
    ]:
        frames = []
        for i,duration in enumerate(durations):
            frames.append({"id":f"{identifier}-f{i}","assetId":"sample-sheet","rect":{"x":i*192,"y":0,"w":192,"h":192},"duration":duration,"origin":{"x":0.5,"y":0.9},"offset":{"x":[0,-3,0,16,14,7,0,0][i],"y":0},"phase":"windup" if i<3 else "strike" if i<5 else "recover" if i<7 else "ready","label":str(i+1),"note":"","annotations":[],"revisions":[]})
        active_from, active_to = frames[3]["id"],frames[4]["id"]
        def event(suffix, kind, trigger="hit", first=active_from, last=active_to, value=40):
            return {"id":identifier+"-"+suffix,"type":kind,"trigger":trigger,"frameId":first,"endFrameId":last,"position":{"x":0.88,"y":0.48},"rect":{"x":0.55,"y":0.28,"w":0.45,"h":0.5},"value":value,"name":suffix}
        clips.append({"id":identifier,"name":name,"kind":"skill" if damage>20 else "normal","frames":frames,"events":[event("attack-window","hitbox","timeline"),event("blade-trail","slash","timeline"),event("swing","sound","timeline"),event("contact","spark"),event("impact","sound"),event("hitstop","hitstop",value=75 if damage>20 else 45)],"settings":{"damage":damage,"knockback":44 if damage>20 else 24,"hitstop":75 if damage>20 else 45,"cancelAt":0.74,"bufferMs":150},"baseline":None})
    project = {"format":"forgeframe.project","version":1,"id":"godot-example","name":"节奏与命中验证","assets":{"sample-sheet":asset},"clips":clips,"activeClipId":clips[0]["id"],"references":{},"parts":[],"rig":None}
    destination = Path(__file__).resolve().parents[1] / "example.forgeframe.json"
    destination.write_text(json.dumps(project,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print(f"Wrote {destination.name} ({destination.stat().st_size:,} bytes)")


if __name__ == "__main__":
    build()
