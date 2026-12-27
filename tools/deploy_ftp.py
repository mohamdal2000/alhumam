import os
import sys
import json
import hashlib
import io
import ftplib

FTP_HOST = "ftpupload.net"
FTP_USER = os.environ.get("FTP_USER")
FTP_PASS = os.environ.get("FTP_PASS")

if not FTP_USER or not FTP_PASS:
    print("ERROR: Missing FTP_USER or FTP_PASS environment variables.")
    sys.exit(1)

print(f"Connecting to {FTP_HOST} as {FTP_USER[:4]}***...")
try:
    ftp = ftplib.FTP(FTP_HOST, timeout=60)
    ftp.login(FTP_USER, FTP_PASS)
    print("FTP Login successful!")
except Exception as e:
    print(f"FTP Connection/Login failed: {e}")
    sys.exit(1)

# Navigate to htdocs
base_dir = "/htdocs"
try:
    ftp.cwd(base_dir)
except Exception:
    try:
        ftp.cwd("htdocs")
        base_dir = "htdocs"
    except Exception as e:
        print(f"Cannot cwd to htdocs: {e}")
        sys.exit(1)

print(f"Remote base directory: {ftp.pwd()}")

EXCLUDE_DIRS = {'.git', '.github', 'node_modules', '.gemini', 'tools'}
EXCLUDE_FILES = {'.gitignore', '.gitattributes', 'README.md', 'plamira-ltd.zip', 'server.js', 'secret.php', 'secret.json', '.env', '.deploy_manifest.json'}
MANIFEST_NAME = ".deploy_manifest.json"

def file_sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()

def load_remote_manifest():
    buf = io.BytesIO()
    try:
        ftp.cwd(base_dir)
        ftp.retrbinary(f"RETR {MANIFEST_NAME}", buf.write)
        return json.loads(buf.getvalue().decode('utf-8'))
    except Exception:
        return {}

def save_remote_manifest(manifest):
    data = json.dumps(manifest, indent=2, sort_keys=True).encode('utf-8')
    try:
        ftp.cwd(base_dir)
        ftp.storbinary(f"STOR {MANIFEST_NAME}", io.BytesIO(data))
        print(f"Updated remote {MANIFEST_NAME} ({len(manifest)} entries).")
    except Exception as err:
        print(f"  [WARN] Failed to upload {MANIFEST_NAME}: {err}")

remote_manifest = load_remote_manifest()
new_manifest = {}
uploaded = 0
errors = 0

def ensure_remote_dir(path):
    parts = path.strip('/').split('/')
    current = base_dir
    ftp.cwd(current)
    for p in parts:
        if not p:
            continue
        try:
            ftp.cwd(p)
        except ftplib.error_perm:
            try:
                ftp.mkd(p)
                ftp.cwd(p)
            except Exception as e:
                pass

for root, dirs, files in os.walk('.'):
    # Filter directories in-place
    dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS and not d.startswith('.')]

    rel_dir = os.path.relpath(root, '.')
    if rel_dir == '.':
        remote_rel = ''
    else:
        remote_rel = rel_dir.replace('\\', '/')

    if remote_rel:
        ensure_remote_dir(remote_rel)
    else:
        ftp.cwd(base_dir)

    for file in files:
        if file in EXCLUDE_FILES or file.endswith(('.zip', '.tmp', '.bat', '.md')) or file.startswith('.env'):
            continue
        
        local_path = os.path.join(root, file)
        local_hash = file_sha256(local_path)
        remote_filename = file
        display_path = f"{remote_rel}/{file}" if remote_rel else file

        # Skip upload only if remote content hash in manifest matches local SHA-256
        if remote_manifest.get(display_path) == local_hash:
            new_manifest[display_path] = local_hash
            continue
        
        try:
            with open(local_path, 'rb') as f:
                ftp.storbinary(f"STOR {remote_filename}", f)
                print(f"  [OK] Uploaded: {display_path}")
                new_manifest[display_path] = local_hash
                uploaded += 1
        except Exception as err:
            print(f"  [ERROR] Failed to upload {display_path}: {err}")
            if display_path in remote_manifest:
                new_manifest[display_path] = remote_manifest[display_path]
            errors += 1

save_remote_manifest(new_manifest)

print("=" * 60)
print(f"Deployment finished: {uploaded} files uploaded, {errors} errors.")
print("=" * 60)

try:
    ftp.quit()
except Exception:
    ftp.close()

if errors > 0 and uploaded == 0:
    sys.exit(1)
