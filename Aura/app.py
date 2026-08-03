"""YT Music Player — Flask backend with yt-dlp audio extraction."""

import subprocess, shutil, json
from flask import Flask, jsonify, request, render_template
from ytmusicapi import YTMusic

app = Flask(__name__)
ytm = YTMusic()


# ── helpers ──────────────────────────────────────────────────────────────────

def _thumb(t, i=-1):
    return t[i].get("url") if t else None


def _song(item):
    vid = item.get("videoId")
    return {
        "id": vid,
        "title": item.get("title", "Unknown"),
        "artist": ", ".join(a["name"] for a in item.get("artists", [])) or "Unknown",
        "album": (item.get("album") or {}).get("name", ""),
        "duration": item.get("duration", ""),
        "thumbnail": _thumb(item.get("thumbnails")),
    }


def _yt_dlp_bin():
    for cmd in ["yt-dlp", "python3 -m yt_dlp"]:
        if cmd.startswith("python") or shutil.which(cmd):
            return cmd.split()
    return ["yt-dlp"]


def _get_audio_url(video_id: str) -> str | None:
    base = _yt_dlp_bin()
    args = ["--format", "bestaudio[ext=m4a]/bestaudio", "--no-download",
            "--print", "url", "--quiet", "--no-warnings"]
    for domain in ["music.youtube.com", "www.youtube.com"]:
        url = f"https://{domain}/watch?v={video_id}"
        for extra in [[], ["--cookies-from-browser", "chrome"],
                      ["--cookies-from-browser", "firefox"],
                      ["--cookies-from-browser", "edge"]]:
            try:
                r = subprocess.run(base + args + extra + [url],
                                   capture_output=True, text=True, timeout=25)
                out = r.stdout.strip()
                if out and out.startswith("http"):
                    return out
            except Exception:
                continue
    return None


# ── pages ────────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")


# ── API: search ──────────────────────────────────────────────────────────────

@app.route("/api/search")
def api_search():
    q = request.args.get("q", "").strip()
    if not q:
        return jsonify([])
    f = request.args.get("filter", "songs")
    results = ytm.search(q, filter=f, limit=25)
    return jsonify([_song(r) for r in results if r.get("videoId")])


@app.route("/api/search_all")
def api_search_all():
    q = request.args.get("q", "").strip()
    if not q:
        return jsonify([])
    seen, songs = set(), []
    for f in ["songs", "videos"]:
        try:
            for r in ytm.search(q, filter=f, limit=15):
                vid = r.get("videoId")
                if vid and vid not in seen:
                    seen.add(vid)
                    songs.append(_song(r))
        except Exception:
            pass
    return jsonify(songs)


@app.route("/api/search_suggestions")
def api_search_suggestions():
    q = request.args.get("q", "").strip()
    if not q:
        return jsonify([])
    try:
        results = ytm.get_search_suggestions(q)
        return jsonify(results)
    except Exception:
        return jsonify([])


# ── API: trending / charts ───────────────────────────────────────────────────

@app.route("/api/trending")
def api_trending():
    try:
        charts = ytm.get_charts()
        songs = charts.get("videos", {}).get("items", [])
        return jsonify([_song(s) for s in songs[:40]])
    except Exception:
        seen, out = set(), []
        for f in ["songs", "videos"]:
            for r in ytm.search("trending music 2025", filter=f, limit=25):
                vid = r.get("videoId")
                if vid and vid not in seen:
                    seen.add(vid)
                    out.append(_song(r))
        return jsonify(out[:40])


# ── API: artist ──────────────────────────────────────────────────────────────

@app.route("/api/artist/<artist_id>")
def api_artist(artist_id: str):
    data = ytm.get_artist(artist_id)
    songs = [_song(s) for s in data.get("songs", {}).get("results", [])]
    albums = []
    for a in data.get("albums", {}).get("results", []):
        albums.append({
            "id": a.get("browseId"), "title": a.get("title", ""),
            "thumbnail": _thumb(a.get("thumbnails")), "year": a.get("year", ""),
        })
    related = []
    for a in data.get("related", {}).get("results", []):
        if a.get("browseId"):
            related.append({
                "id": a.get("browseId"), "name": a.get("name", "Unknown"),
                "thumbnail": _thumb(a.get("thumbnails")),
            })
    return jsonify({
        "id": artist_id,
        "name": data.get("name", "Unknown"),
        "description": data.get("description", ""),
        "thumbnail": _thumb(data.get("thumbnails")),
        "songs": songs, "albums": albums, "related": related,
    })


# ── API: album ───────────────────────────────────────────────────────────────

@app.route("/api/album/<browse_id>")
def api_album(browse_id: str):
    data = ytm.get_album(browse_id)
    songs = [_song(t) for t in data.get("tracks", [])]
    return jsonify({
        "title": data.get("title", ""),
        "artist": ", ".join(a["name"] for a in data.get("artists", [])),
        "thumbnail": _thumb(data.get("thumbnails")),
        "year": data.get("year", ""),
        "description": data.get("description", ""),
        "songs": songs,
    })


# ── API: playlist ────────────────────────────────────────────────────────────

@app.route("/api/playlist/<playlist_id>")
def api_playlist(playlist_id: str):
    data = ytm.get_playlist(playlist_id, limit=50)
    songs = [_song(t) for t in data.get("tracks", [])]
    return jsonify({
        "title": data.get("title", ""),
        "description": data.get("description", ""),
        "thumbnail": _thumb(data.get("thumbnails")),
        "songs": songs,
    })


# ── API: suggestions / radio ────────────────────────────────────────────────

@app.route("/api/suggestions/<video_id>")
def api_suggestions(video_id: str):
    try:
        data = ytm.get_watch_playlist(video_id, limit=20)
        songs = [_song(t) for t in data.get("tracks", []) if t.get("videoId")]
        return jsonify(songs)
    except Exception:
        return jsonify([])


@app.route("/api/radio/<video_id>")
def api_radio(video_id: str):
    """Get a radio/mix based on a song."""
    try:
        data = ytm.get_watch_playlist(video_id, limit=25)
        songs = [_song(t) for t in data.get("tracks", []) if t.get("videoId")]
        return jsonify(songs)
    except Exception:
        return jsonify([])


# ── API: audio stream (yt-dlp, ad-free) ─────────────────────────────────────

@app.route("/api/audio/<video_id>")
def api_audio(video_id: str):
    url = _get_audio_url(video_id)
    if url:
        return jsonify({"url": url})
    return jsonify({"error": "Could not extract audio"}), 404


# ── API: resolve video ──────────────────────────────────────────────────────

@app.route("/api/resolve/<video_id>")
def api_resolve(video_id: str):
    try:
        song_data = ytm.get_song(video_id)
        title = song_data.get("videoDetails", {}).get("title", "")
        author = song_data.get("videoDetails", {}).get("author", "")
        query = f"{title} {author}"
        for f in ["videos", None]:
            results = ytm.search(query, filter=f, limit=5) if f else ytm.search(query, limit=5)
            for r in results:
                vid = r.get("videoId")
                if vid:
                    return jsonify({"videoId": vid, "title": r.get("title", ""), "resolved": True})
    except Exception:
        pass
    return jsonify({"videoId": video_id, "resolved": False})


# ── API: explore / moods ─────────────────────────────────────────────────────

@app.route("/api/explore")
def api_explore():
    """Get explore/home page content."""
    result = {"genres": [], "moods": []}
    try:
        # get home page content
        home = ytm.get_home(limit=6)
        sections = []
        for section in home:
            title = section.get("title", "")
            items = []
            for item in section.get("contents", []):
                if item.get("videoId"):
                    items.append(_song(item))
                elif item.get("browseId"):
                    items.append({
                        "id": item.get("browseId"),
                        "title": item.get("title", ""),
                        "thumbnail": _thumb(item.get("thumbnails")),
                        "type": item.get("type", ""),
                    })
            if items:
                sections.append({"title": title, "items": items[:8]})
        result["home"] = sections
    except Exception:
        result["home"] = []
    return jsonify(result)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)
