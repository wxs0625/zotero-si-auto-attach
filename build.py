#!/usr/bin/env python3
import os, zipfile, json

def build():
    root = os.path.dirname(os.path.abspath(__file__))
    manifest_path = os.path.join(root, "manifest.json")
    with open(manifest_path, "r", encoding="utf-8") as f:
        manifest = json.load(f)
    version = manifest.get("version", "1.0.0")
    out_name = f"zotero-si-auto-attach-{version}.xpi"
    out_path = os.path.join(root, out_name)

    exclude_exts = {".xpi", ".git", ".gitignore", ".pyc"}
    exclude_dirs = {".git", ".github", "__pycache__"}

    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for r, dirs, files in os.walk(root):
            dirs[:] = [d for d in dirs if d not in exclude_dirs]
            for file in sorted(files):
                if file.endswith(tuple(exclude_exts)) or file == "build.py":
                    continue
                full_path = os.path.join(r, file)
                rel_path = os.path.relpath(full_path, root).replace("\\", "/")
                zf.write(full_path, rel_path)

    print(f"Successfully built {out_name} ({os.path.getsize(out_path)} bytes)")

if __name__ == "__main__":
    build()
