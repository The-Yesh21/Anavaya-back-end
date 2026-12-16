import os, sys, json, time, subprocess, shutil

PROJECT_ID = "dab5b8a1-d18c-4b8e-b406-f11e12799e1e"
OPENMOTION_DIR = r"C:\Users\Yeshwanth\openmotion"
DATA_DIR = r"C:\Users\Yeshwanth\.openmotion\data"

env = os.environ.copy()
env['MOTION_DATA_DIR'] = DATA_DIR

print("[1/6] Launching OpenMotion MCP service...")
proc = subprocess.Popen(
    ['node', '--experimental-strip-types', 'mcp.ts'],
    cwd=OPENMOTION_DIR,
    env=env,
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    text=True,
    encoding='utf-8'
)

def send_rpc(method, params=None, req_id=1):
    req = {'jsonrpc': '2.0', 'id': req_id, 'method': method}
    if params is not None:
        req['params'] = params
    proc.stdin.write(json.dumps(req) + '\n')
    proc.stdin.flush()
    line = proc.stdout.readline()
    return json.loads(line)

# Initialize
init_resp = send_rpc('initialize', {
    'protocolVersion': '2024-11-05',
    'capabilities': {},
    'clientInfo': {'name': 'audio-integrator', 'version': '2.0'}
}, 1)
print("Initialized OpenMotion MCP:", init_resp.get('result', {}).get('serverInfo', {}))

proc.stdin.write(json.dumps({'jsonrpc': '2.0', 'method': 'notifications/initialized'}) + '\n')
proc.stdin.flush()

# Step 1: list versions to find current latest versionId and revision
print("[2/6] Querying current project versions...")
ver_resp = send_rpc('tools/call', {
    'name': 'openmotion_list_versions',
    'arguments': {'projectId': PROJECT_ID}
}, 2)

ver_content = ver_resp['result']['content'][0]['text']
ver_data = json.loads(ver_content)
latest_ver = ver_data['versions'][0]
current_version_id = latest_ver['versionId']
current_revision = latest_ver['revision']
print(f"Current VersionId: {current_version_id}")
print(f"Current Revision: {current_revision}")

# Step 2: Read clean index.html from project directory
index_path = os.path.join(DATA_DIR, "projects", PROJECT_ID, "index.html")
with open(index_path, 'r', encoding='utf-8') as f:
    clean_index_html = f.read()

# Step 3: Call openmotion_edit_project to record new version with clean index.html
print("[3/6] Committing clean single-soundtrack index.html via openmotion_edit_project...")
edit_resp = send_rpc('tools/call', {
    'name': 'openmotion_edit_project',
    'arguments': {
        'projectId': PROJECT_ID,
        'requestId': f'req-clean-audio-{int(time.time())}',
        'expectedRevision': current_revision,
        'expectedVersionId': current_version_id,
        'summary': 'Mastered soundtrack v2 (-14 LUFS, 6dB VO ducking, punchy SFX) and removed duplicate VO tracks to eliminate echo ripple',
        'files': [
            {'path': 'index.html', 'content': clean_index_html}
        ]
    }
}, 3)

if edit_resp.get('result', {}).get('isError'):
    print("Error during edit:", edit_resp['result']['content'][0]['text'])
    sys.exit(1)

edit_content = edit_resp['result']['content'][0]['text']
edit_data = json.loads(edit_content)
new_revision = edit_data['revision']
new_version_id = edit_data['version']['versionId']
print(f"New Version committed: {new_version_id}")
print(f"New Revision: {new_revision}")

# Step 4: Verify with openmotion_open_preview
print("[4/6] Verifying with openmotion_open_preview...")
preview_resp = send_rpc('tools/call', {
    'name': 'openmotion_open_preview',
    'arguments': {
        'projectId': PROJECT_ID,
        'expectedRevision': new_revision,
        'expectedVersionId': new_version_id
    }
}, 4)
preview_content = preview_resp['result']['content'][0]['text']
print("Preview response:", preview_content[:300])

# Step 5: Request export
print("[5/6] Requesting MP4 export via openmotion_export_request...")
export_req_resp = send_rpc('tools/call', {
    'name': 'openmotion_export_request',
    'arguments': {
        'projectId': PROJECT_ID,
        'requestId': f'req-export-audio-v2-{int(time.time())}',
        'audio': 'required',
        'expectedRevision': new_revision,
        'versionId': new_version_id
    }
}, 5)

export_req_content = export_req_resp['result']['content'][0]['text']
export_req_data = json.loads(export_req_content)
print("Export request response:", json.dumps(export_req_data, indent=2))
job_id = export_req_data.get('jobId') or export_req_data.get('exportJobId')
print(f"Export Job ID: {job_id}")

# Step 6: Poll until completed
print("[6/6] Polling export progress...")
start_time = time.time()
completed = False
output_file = None

while time.time() - start_time < 300: # 5 min timeout
    time.sleep(10)
    status_resp = send_rpc('tools/call', {
        'name': 'openmotion_get_project',
        'arguments': {
            'projectId': PROJECT_ID,
            'exportJobId': job_id
        }
    }, 6)
    status_content = status_resp['result']['content'][0]['text']
    status_data = json.loads(status_content)
    export_job = status_data.get('exportJob') or {}
    job_status = export_job.get('status')
    progress = export_job.get('progress', 0)
    print(f"[{int(time.time() - start_time)}s] Export status: {job_status} (progress: {progress}%)")

    if job_status == 'completed':
        completed = True
        output_file = export_job.get('outputPath') or export_job.get('result', {}).get('outputPath')
        print(f"Export completed! Output file: {output_file}")
        break
    elif job_status == 'failed':
        print(f"Export failed! Diagnostics: {export_job.get('error') or export_job.get('diagnostics')}")
        break

proc.kill()

if not completed:
    print("Export did not complete in time.")
    sys.exit(1)

# Check output file on disk
if not output_file or not os.path.exists(output_file):
    # Try looking in C:\Users\Yeshwanth\.openmotion\data\exports\<job_id>\
    possible_dir = os.path.join(DATA_DIR, "exports", job_id)
    if os.path.exists(possible_dir):
        for fname in os.listdir(possible_dir):
            if fname.endswith(".mp4"):
                output_file = os.path.join(possible_dir, fname)
                break

print(f"Final output MP4: {output_file} ({os.path.getsize(output_file)} bytes)")

# Copy to destinations
dest1 = r"F:\major_project\anavaya_launch_film_openmotion.mp4"
dest2 = r"F:\major_project\anavaya-film\Anavaya_ The Weight of Justice.mp4"
os.makedirs(os.path.dirname(dest2), exist_ok=True)

shutil.copyfile(output_file, dest1)
print(f"Copied to {dest1} ({os.path.getsize(dest1)} bytes)")
shutil.copyfile(output_file, dest2)
print(f"Copied to {dest2} ({os.path.getsize(dest2)} bytes)")

# Generate 9:16 vertical cut
dest_9x16 = r"F:\major_project\anavaya-film\Anavaya_Launch_Film_9x16.mp4"
print(f"Generating 9:16 vertical cut -> {dest_9x16}...")
cmd_9x16 = [
    'ffmpeg', '-y', '-i', dest1,
    '-filter_complex',
    '[0:v]split=2[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=25:5[bg_blur];[fg]scale=1080:-2[fg_scaled];[bg_blur][fg_scaled]overlay=(W-w)/2:(H-h)/2',
    '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-c:a', 'copy',
    dest_9x16
]
subprocess.run(cmd_9x16, check=True)
print(f"Generated 9:16 vertical cut ({os.path.getsize(dest_9x16)} bytes)")
print("ALL TASKS COMPLETED SUCCESSFULLY!")
