import os, sys, shutil, json, hashlib, subprocess

scratch_dir = r"C:\Users\Yeshwanth\.gemini\antigravity-cli\brain\fee4464e-747c-4266-a02c-0c9ce5a061a9\scratch"
master_wav = os.path.join(scratch_dir, "master_soundtrack_v2_14lufs.wav")

proj_dir = r"C:\Users\Yeshwanth\.openmotion\data\projects\dab5b8a1-d18c-4b8e-b406-f11e12799e1e"
index_html_path = os.path.join(proj_dir, "index.html")
motion_assets_path = os.path.join(proj_dir, "motion-assets.json")
target_wav = os.path.join(proj_dir, "assets", "imported", "10ef916a-63ab-492d-8e49-fc9c70df32f5.wav")

print("1. Replacing asset wav with master_soundtrack_v2_14lufs.wav...")
shutil.copyfile(master_wav, target_wav)
size = os.path.getsize(target_wav)
with open(target_wav, "rb") as f:
    sha256 = hashlib.sha256(f.read()).hexdigest()
print(f"Replaced {target_wav}: size={size}, sha256={sha256}")

print("2. Updating motion-assets.json...")
with open(motion_assets_path, "r", encoding="utf-8") as f:
    assets = json.load(f)

for item in assets:
    if item.get("itemId") == "soundtrack":
        item["size"] = size
        item["sha256"] = sha256
        item["duration"] = 60
        item["name"] = "master_soundtrack_v2_14lufs.wav"

# Also remove vo1..vo6 from motion-assets.json if desired, or keep them
with open(motion_assets_path, "w", encoding="utf-8") as f:
    json.dump(assets, f, indent=2)
print("Updated motion-assets.json")

print("3. Updating index.html to remove VO tags and set master soundtrack volume to 1.0...")
with open(index_html_path, "r", encoding="utf-8") as f:
    content = f.read()

# Replace soundtrack volume from 0.65 to 1.0
content = content.replace('data-volume="0.65"', 'data-volume="1.0"')

# Remove vo1..vo6 audio tags
lines = content.splitlines()
new_lines = []
skip = False
for line in lines:
    if any(f'id="audio-vo{i}"' in line for i in range(1, 7)):
        print(f"Removing line: {line.strip()}")
        continue
    if "<!-- Voiceover Tracks -->" in line:
        continue
    new_lines.append(line)

new_content = "\n".join(new_lines)
with open(index_html_path, "w", encoding="utf-8") as f:
    f.write(new_content)
print("Updated index.html successfully!")
