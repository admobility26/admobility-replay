import json
import os
from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

package = "com.admobility26.replay"
track = os.environ["PLAY_TRACK"].strip()
if not track or track.lower() in {"production", "internal", "beta"} or ":" in track:
    raise SystemExit("Configure the existing mobile closed testing track (not production, open or internal).")
credentials = Credentials.from_service_account_info(
    json.loads(os.environ["PLAY_CREDENTIALS"]),
    scopes=["https://www.googleapis.com/auth/androidpublisher"],
)
api = build("androidpublisher", "v3", credentials=credentials, cache_discovery=False)
edits = api.edits()
edit = edits.insert(packageName=package, body={}).execute()["id"]
committed = False
try:
    existing = edits.tracks().get(packageName=package, editId=edit, track=track).execute()
    if existing.get("track") != track:
        raise RuntimeError("Unexpected track")
    if any(r.get("status") in {"draft", "inProgress", "halted"} for r in existing.get("releases", [])):
        raise RuntimeError("Existing unfinished release: review Play Console first")
    bundle = edits.bundles().upload(packageName=package, editId=edit,
        media_body=MediaFileUpload("signed/AD-Replay.aab", mimetype="application/octet-stream", resumable=True)).execute()
    version = str(bundle["versionCode"])
    edits.tracks().update(packageName=package, editId=edit, track=track,
        body={"track":track,"releases":[{"versionCodes":[version],"status":"completed",
        "releaseNotes":[{"language":"es-ES","text":"Actualización de la versión de pruebas."}]}]}).execute()
    edits.validate(packageName=package, editId=edit).execute()
    edits.commit(packageName=package, editId=edit).execute()
    committed = True
    print("Closed testing release submitted:", version)
finally:
    if not committed:
        edits.delete(packageName=package, editId=edit).execute()
