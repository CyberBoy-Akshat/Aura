/* ── YT Music Player v3 ─────────────────────────────────────────────────── */

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

// ── State ──────────────────────────────────────────────────────────────────
let queue = [], queueIdx = -1;
let ytPlayer = null, ytReady = false, ytApiLoaded = false;
let isPlaying = false, progressTimer = null;
let shuffleOn = false, repeatMode = 0;
let history = JSON.parse(localStorage.getItem("ythistory") || "[]");
let liked = new Set(JSON.parse(localStorage.getItem("ytliked") || "[]"));
let currentVideoId = null, useAudioEl = false;
let viewHistory = ["home"], viewIdx = 0;

const loading = $("#loadingOverlay");
const audioEl = $("#audioPlayer");

// ── YouTube API ────────────────────────────────────────────────────────────
window.onYouTubeIframeAPIReady = () => { ytApiLoaded = true; createPlayer(); };

function createPlayer() {
  if (ytPlayer || !ytApiLoaded) return;
  try {
    ytPlayer = new YT.Player("ytPlayer", {
      height: "1", width: "1", videoId: "",
      playerVars: { autoplay: 0, controls: 0, disablekb: 1, iv_load_policy: 3, modestbranding: 1, playsinline: 1 },
      events: {
        onReady: () => { ytReady = true; if (currentVideoId) ytPlayer.loadVideoById(currentVideoId); },
        onStateChange: e => {
          if (e.data === YT.PlayerState.ENDED) handleEnded();
          if (!useAudioEl) { isPlaying = e.data === YT.PlayerState.PLAYING; updatePlayBtn(); isPlaying ? startProgress() : stopProgress(); }
        },
        onError: () => { if (currentVideoId) playViaAudio(currentVideoId); },
      },
    });
  } catch { /* fallback */ }
}
setTimeout(() => { if (!ytApiLoaded) { ytApiLoaded = true; createPlayer(); } }, 5000);

// ── Helpers ────────────────────────────────────────────────────────────────
function showLoading() { loading.classList.remove("hidden"); }
function hideLoading() { loading.classList.add("hidden"); }
function fmtTime(s) { if (!s || !isFinite(s)) return "0:00"; const m = Math.floor(s / 60); return `${m}:${Math.floor(s % 60).toString().padStart(2, "0")}`; }
function saveHistory() { localStorage.setItem("ythistory", JSON.stringify(history.slice(0, 200))); }
function saveLiked() { localStorage.setItem("ytliked", JSON.stringify([...liked])); }

function setAccentFromImage(imgUrl) {
  const c = document.createElement("canvas"); c.width = c.height = 1;
  const ctx = c.getContext("2d"); const i = new Image(); i.crossOrigin = "anonymous";
  i.onload = () => {
    ctx.drawImage(i, 0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    const bg = `radial-gradient(ellipse at 20% 50%,rgba(${r},${g},${b},0.15),transparent 60%),radial-gradient(ellipse at 80% 20%,rgba(${r},${g},${b},0.08),transparent 50%),#000`;
    $("#bgGradient").style.background = bg;
    document.documentElement.style.setProperty("--accent", `rgb(${r},${g},${b})`);
  };
  i.src = imgUrl;
}

// ── Greeting ───────────────────────────────────────────────────────────────
function updateGreeting() {
  const h = new Date().getHours();
  const txt = h < 6 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  $("#greetingText").textContent = txt;
}

// ── Navigation ─────────────────────────────────────────────────────────────
function switchView(name) {
  $$(".view").forEach(v => v.classList.remove("active"));
  $(`#view-${name}`)?.classList.add("active");
  $$(".nav-item").forEach(n => n.classList.toggle("active", n.dataset.view === name));
  $("#mainContent").scrollTop = 0;
  if (viewHistory[viewIdx] !== name) { viewHistory = viewHistory.slice(0, viewIdx + 1); viewHistory.push(name); viewIdx = viewHistory.length - 1; }
  updateNavArrows();
}

function updateNavArrows() {
  $("#btnBack").style.opacity = viewIdx > 0 ? "1" : "0.3";
  $("#btnForward").style.opacity = viewIdx < viewHistory.length - 1 ? "1" : "0.3";
}

$("#btnBack").addEventListener("click", () => { if (viewIdx > 0) { viewIdx--; switchView(viewHistory[viewIdx]); } });
$("#btnForward").addEventListener("click", () => { if (viewIdx < viewHistory.length - 1) { viewIdx++; switchView(viewHistory[viewIdx]); } });

$$(".nav-item").forEach(el => {
  el.addEventListener("click", e => {
    e.preventDefault(); const v = el.dataset.view; switchView(v);
    if (v === "trending") loadTrending(true);
    if (v === "history") renderHistory();
    if (v === "liked") renderLiked();
    if (v === "library") updateLibraryCounts();
    if (v === "explore") loadExplore();
  });
});

$$(".lib-card, .see-all").forEach(el => {
  el.addEventListener("click", () => { const v = el.dataset.view; if (v) switchView(v); });
});

// ── Render Songs ───────────────────────────────────────────────────────────
const FALLBACK_IMG = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0%25' y1='0%25' x2='100%25' y2='100%25'%3E%3Cstop offset='0%25' stop-color='%232a2a3e'/%3E%3Cstop offset='100%25' stop-color='%231a1a2e'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect fill='url(%23g)' width='100' height='100'/%3E%3Ccircle cx='50' cy='45' r='20' fill='none' stroke='%23667eea' stroke-width='3'/%3E%3Cpath d='M38 65 L38 45 A12 12 0 1 1 62 45 L62 70 Z' fill='%23667eea'/%3E%3C/svg%3E";

function handleImageError(img) {
  if (img.src !== FALLBACK_IMG) {
    img.src = FALLBACK_IMG;
    img.onerror = null; // Prevent infinite loop
  }
}

function renderSongs(songs, container) {
  if (!container || !songs?.length) {
    if (container) container.innerHTML = '<div class="empty-state"><i class="fa-solid fa-music"></i><p>No songs found</p></div>';
    return;
  }
  
  container.innerHTML = songs.map((s, i) => `
    <div class="song-card${currentVideoId === s.id ? ' active' : ''}" data-idx="${i}" data-id="${s.id}">
      <div class="thumb-wrap">
        <img src="${s.thumbnail || FALLBACK_IMG}" alt="" loading="lazy" class="song-thumb">
        <div class="play-overlay"><div class="play-icon"><i class="fa-solid fa-play"></i></div></div>
      </div>
      <div class="info">
        <div class="title" title="${s.title}">${s.title}</div>
        <div class="artist" data-artist="${s.artist}">${s.artist}</div>
        ${s.duration ? `<div class="duration">${s.duration}</div>` : ''}
      </div>
    </div>`).join("");

  // Attach image error handlers after rendering
  container.querySelectorAll(".song-thumb").forEach(img => {
    img.addEventListener("error", () => handleImageError(img));
  });

  container.querySelectorAll(".song-card").forEach(card => {
    card.addEventListener("click", () => { playSongFromList(songs, parseInt(card.dataset.idx)); });
  });
  container.querySelectorAll(".artist").forEach(el => {
    el.addEventListener("click", e => { e.stopPropagation(); const n = el.dataset.artist; if (n && n !== "Unknown") doSearch(n); });
  });
}

function renderAlbums(albums, container) {
  if (!container || !albums?.length) {
    if (container) container.innerHTML = '<div class="empty-state"><i class="fa-solid fa-compact-disc"></i><p>No albums found</p></div>';
    return;
  }
  
  container.innerHTML = albums.map(a => `
    <div class="album-card" data-id="${a.id}">
      <img src="${a.thumbnail || FALLBACK_IMG}" alt="" loading="lazy" class="album-thumb">
      <div class="info"><div class="title">${a.title}</div><div class="year">${a.year || ''}</div></div>
    </div>`).join("");
  
  // Attach image error handlers
  container.querySelectorAll(".album-thumb").forEach(img => {
    img.addEventListener("error", () => handleImageError(img));
  });
  
  container.querySelectorAll(".album-card").forEach(c => c.addEventListener("click", () => loadAlbum(c.dataset.id)));
}

function renderArtists(artists, container) {
  if (!container || !artists?.length) {
    if (container) container.innerHTML = '<div class="empty-state"><i class="fa-solid fa-user"></i><p>No artists found</p></div>';
    return;
  }
  
  container.innerHTML = artists.map(a => `
    <div class="artist-card" data-id="${a.id}">
      <img src="${a.thumbnail || FALLBACK_IMG}" alt="" loading="lazy" class="artist-thumb">
      <span>${a.name}</span>
    </div>`).join("");
  
  // Attach image error handlers
  container.querySelectorAll(".artist-thumb").forEach(img => {
    img.addEventListener("error", () => handleImageError(img));
  });
  
  container.querySelectorAll(".artist-card").forEach(c => c.addEventListener("click", () => loadArtist(c.dataset.id)));
}

// ── API ────────────────────────────────────────────────────────────────────
async function api(path) { const r = await fetch(path); if (!r.ok) throw new Error(r.status); return r.json(); }

async function loadTrending(full = false) {
  showLoading();
  try {
    const songs = await api("/api/trending");
    renderSongs(songs, full ? $("#trendingFull") : $("#trendingGrid"));
    if (!full) { renderSongs(songs, $("#trendingGrid")); loadQuickPicks(songs); }
  } catch (e) { console.error(e); }
  hideLoading();
}

async function loadQuickPicks(songs) {
  const picks = songs.slice(0, 6);
  $("#quickPicks").innerHTML = picks.map(s => `
    <div class="quick-pick" data-id="${s.id}">
      <img src="${s.thumbnail || FALLBACK_IMG}" alt="" class="qp-thumb">
      <span>${s.title}</span>
    </div>`).join("");
  
  // Attach image error handlers
  $("#quickPicks").querySelectorAll(".qp-thumb").forEach(img => {
    img.addEventListener("error", () => handleImageError(img));
  });
  
  $("#quickPicks").querySelectorAll(".quick-pick").forEach(el => {
    el.addEventListener("click", () => {
      playSongFromList(picks, picks.findIndex(s => s.id === el.dataset.id));
    });
  });
}

async function doSearch(query) {
  if (!query.trim()) return;
  switchView("search");
  $("#searchFilters").style.display = "flex";
  showLoading();
  try {
    const songs = await api(`/api/search_all?q=${encodeURIComponent(query)}`);
    renderSongs(songs, $("#searchResults"));
  } catch (e) { console.error(e); }
  hideLoading();
}

async function loadArtist(artistId) {
  switchView("artist"); showLoading();
  try {
    const data = await api(`/api/artist/${artistId}`);
    $("#artistHero").innerHTML = `
      <img src="${data.thumbnail || FALLBACK_IMG}" alt="" class="artist-hero-thumb">
      <div class="info"><div class="name">${data.name}</div><div class="desc">${data.description || ''}</div></div>`;
    
    // Attach image error handler for artist hero
    const heroThumb = $("#artistHero img");
    if (heroThumb) heroThumb.addEventListener("error", () => handleImageError(heroThumb));
    
    $("#artistActions").innerHTML = `<button class="play-all-btn"><i class="fa-solid fa-play"></i> Play all</button>`;
    const playAllBtn = $(".play-all-btn");
    if (playAllBtn && data.songs.length) {
      playAllBtn.addEventListener("click", () => { playSongFromList(data.songs, 0); });
    }
    renderSongs(data.songs, $("#artistSongs"));
    if (data.albums.length) {
      $("#artistAlbumsTitle").style.display = "block";
      renderAlbums(data.albums, $("#artistAlbums"));
    }
    if (data.related.length) {
      $("#artistRelatedTitle").style.display = "block";
      renderArtists(data.related, $("#artistRelated"));
    }
  } catch (e) { console.error(e); }
  hideLoading();
}

async function loadAlbum(browseId) {
  switchView("album"); showLoading();
  try {
    const data = await api(`/api/album/${browseId}`);
    $("#albumHero").innerHTML = `
      <img src="${data.thumbnail || FALLBACK_IMG}" alt="" class="album-hero-thumb">
      <div class="info"><div class="name">${data.title}</div><div class="meta">${data.artist} · ${data.year || ''} · ${data.songs.length} songs</div></div>`;
    
    // Attach image error handler for album hero
    const heroThumb = $("#albumHero img");
    if (heroThumb) heroThumb.addEventListener("error", () => handleImageError(heroThumb));
    
    renderSongs(data.songs, $("#albumSongs"));
  } catch (e) { console.error(e); }
  hideLoading();
}

async function loadExplore() {
  showLoading();
  try {
    const data = await api("/api/explore");
    let html = '';
    (data.home || []).forEach((section, i) => {
      html += `<div class="section"><div class="section-header"><h2>${section.title}</h2></div><div class="song-grid">`;
      section.items.forEach(item => {
        if (item.id && item.id.startsWith("MPRE")) {
          html += `<div class="album-card" data-id="${item.id}"><img src="${item.thumbnail || FALLBACK_IMG}" alt="" class="explore-thumb"><div class="info"><div class="title">${item.title}</div></div></div>`;
        } else if (item.id) {
          html += `<div class="song-card" data-id="${item.id}"><div class="thumb-wrap"><img src="${item.thumbnail || FALLBACK_IMG}" alt="" class="explore-thumb"><div class="play-overlay"><div class="play-icon"><i class="fa-solid fa-play"></i></div></div></div><div class="info"><div class="title">${item.title}</div></div></div>`;
        }
      });
      html += `</div></div>`;
    });
    $("#exploreContent").innerHTML = html || '<p class="empty-state">Explore will load with trending content</p>';
    
    // Attach image error handlers for explore content
    setTimeout(() => {
      $("#exploreContent").querySelectorAll(".explore-thumb").forEach(img => {
        img.addEventListener("error", () => handleImageError(img));
      });
    }, 0);
  } catch (e) { console.error(e); }
  hideLoading();
}

function renderHistory() {
  if (history.length === 0) { $("#historyGrid").innerHTML = ""; $("#historyEmpty").style.display = "block"; }
  else { $("#historyEmpty").style.display = "none"; renderSongs(history, $("#historyGrid")); }
}

function renderLiked() {
  const likedSongs = history.filter(s => liked.has(s.id));
  if (likedSongs.length === 0) { $("#likedGrid").innerHTML = ""; $("#likedEmpty").style.display = "block"; }
  else { $("#likedEmpty").style.display = "none"; renderSongs(likedSongs, $("#likedGrid")); }
}

function updateLibraryCounts() {
  $("#likedCount").textContent = liked.size;
  $("#historyCount").textContent = history.length;
}

// ── Search Suggestions ─────────────────────────────────────────────────────
let suggestTimer;
$("#searchInput").addEventListener("input", () => {
  clearTimeout(suggestTimer);
  const q = $("#searchInput").value.trim();
  if (!q) { $("#searchSuggestions").classList.remove("open"); return; }
  suggestTimer = setTimeout(async () => {
    try {
      const sugs = await api(`/api/search_suggestions?q=${encodeURIComponent(q)}`);
      if (sugs.length) {
        $("#searchSuggestions").innerHTML = sugs.map(s => `<div class="suggestion"><i class="fa-solid fa-magnifying-glass"></i>${s}</div>`).join("");
        $("#searchSuggestions").classList.add("open");
        $("#searchSuggestions").querySelectorAll(".suggestion").forEach(el => {
          el.addEventListener("click", () => { $("#searchInput").value = el.textContent; $("#searchSuggestions").classList.remove("open"); doSearch(el.textContent); });
        });
      } else { $("#searchSuggestions").classList.remove("open"); }
    } catch { $("#searchSuggestions").classList.remove("open"); }
  }, 300);
});
$("#searchInput").addEventListener("keydown", e => {
  if (e.key === "Enter") { clearTimeout(suggestTimer); $("#searchSuggestions").classList.remove("open"); doSearch($("#searchInput").value); }
});
document.addEventListener("click", e => { if (!e.target.closest(".search-box")) $("#searchSuggestions").classList.remove("open"); });

// Search filters
$$(".filter-chip").forEach(el => {
  el.addEventListener("click", async () => {
    $$(".filter-chip").forEach(c => c.classList.remove("active"));
    el.classList.add("active");
    const q = $("#searchInput").value.trim();
    if (!q) return;
    const f = el.dataset.filter;
    showLoading();
    try {
      const endpoint = f === "all" ? `/api/search_all?q=${encodeURIComponent(q)}` : `/api/search?q=${encodeURIComponent(q)}&filter=${f}`;
      const songs = await api(endpoint);
      renderSongs(songs, $("#searchResults"));
    } catch {}
    hideLoading();
  });
});

// ── Player ─────────────────────────────────────────────────────────────────
async function playSongFromList(songs, idx) {
  const song = songs[idx];
  if (!song) return;
  // play the song, then build queue from suggestions
  currentVideoId = song.id;
  queueIdx = 0;
  queue = [song];
  await playSong(0);
  // load suggestions as the new queue
  try {
    const sugs = await api(`/api/suggestions/${song.id}`);
    const existing = new Set([song.id]);
    queue = [song, ...sugs.filter(s => !existing.has(s.id))];
    renderQueue();
  } catch {}
}

async function playSong(idx) {
  if (idx < 0 || idx >= queue.length) return;
  queueIdx = idx;
  const song = queue[idx];
  currentVideoId = song.id;

  // CRITICAL: Stop any currently playing audio/video BEFORE starting new one
  audioEl.pause(); 
  audioEl.src = "";
  audioEl.load(); // Reset the audio element completely
  
  if (ytPlayer) {
    try { ytPlayer.stopVideo(); } catch {}
  }
  useAudioEl = false;
  isPlaying = false;
  stopProgress();

  // update UI everywhere
  const thumb = song.thumbnail || FALLBACK_IMG;
  $("#playerTitle").textContent = song.title;
  $("#playerArtist").textContent = song.artist;
  $("#playerThumb").src = thumb;
  $("#playerThumb").onerror = function() { this.src = FALLBACK_IMG; };
  $("#miniTitle").textContent = song.title;
  $("#miniArtist").textContent = song.artist;
  $("#miniThumb").src = thumb;
  $("#miniThumb").onerror = function() { this.src = FALLBACK_IMG; };
  $("#npfTitle").textContent = song.title;
  $("#npfArtist").textContent = song.artist;
  $("#npfThumb").src = thumb;
  $("#npfThumb").onerror = function() { this.src = FALLBACK_IMG; };
  document.title = `${song.title} · ${song.artist} — Aura`;

  if (thumb && thumb !== FALLBACK_IMG) setAccentFromImage(thumb);
  updateLikeBtn(song.id);

  // highlight active
  $$(".song-card").forEach(c => c.classList.remove("active"));
  $$(`[data-id="${song.id}"]`).forEach(c => c.classList.add("active"));

  // PRIMARY: play via yt-dlp audio (no ads!)
  await playViaAudio(song.id);

  // history
  history = history.filter(h => h.id !== song.id);
  history.unshift(song);
  saveHistory();

  // auto-suggestions
  if (queue.length < 8) loadSuggestions(song.id);
  renderQueue();
  updateMiniEq();
}

async function playViaAudio(videoId) {
  try {
    const data = await api(`/api/audio/${videoId}`);
    if (data.url) {
      useAudioEl = true;
      audioEl.src = data.url;
      audioEl.volume = parseInt($("#volumeBar").value) / 100;
      // Ensure previous playback is stopped
      audioEl.pause();
      audioEl.currentTime = 0;
      await audioEl.play();
      isPlaying = true;
      updatePlayBtn();
      startProgressAudio();
      updateMiniEq();
      return;
    }
  } catch (e) { console.error("Audio extraction error:", e); }
  // fallback to YouTube embed
  playViaYouTube(videoId);
}

function playViaYouTube(videoId) {
  useAudioEl = false;
  // Stop audio element first
  audioEl.pause();
  audioEl.src = "";
  audioEl.load();
  
  if (ytReady && ytPlayer?.loadVideoById) {
    ytPlayer.loadVideoById(videoId);
    ytPlayer.setVolume(parseInt($("#volumeBar").value));
  }
}

async function loadSuggestions(videoId) {
  try {
    const songs = await api(`/api/suggestions/${videoId}`);
    if (songs.length) {
      const existing = new Set(queue.map(s => s.id));
      queue = [...queue, ...songs.filter(s => !existing.has(s.id))];
      renderQueue();
    }
  } catch {}
}

function handleEnded() {
  if (repeatMode === 2) {
    if (useAudioEl) { audioEl.currentTime = 0; audioEl.play(); }
    else if (ytPlayer?.seekTo) { ytPlayer.seekTo(0); ytPlayer.playVideo(); }
  } else if (queueIdx < queue.length - 1) { playSong(queueIdx + 1); }
  else if (repeatMode === 1) { playSong(0); }
  else { isPlaying = false; updatePlayBtn(); stopProgress(); updateMiniEq(); }
}

function playNext() {
  if (shuffleOn) { let r; do { r = Math.floor(Math.random() * queue.length); } while (r === queueIdx && queue.length > 1); playSong(r); }
  else if (queueIdx < queue.length - 1) playSong(queueIdx + 1);
  else if (repeatMode) playSong(0);
}

function playPrev() {
  if (useAudioEl && audioEl.currentTime > 3) audioEl.currentTime = 0;
  else if (ytPlayer?.getCurrentTime?.() > 3) ytPlayer.seekTo(0);
  else if (queueIdx > 0) playSong(queueIdx - 1);
}

function togglePlay() {
  if (queueIdx < 0) return;
  if (useAudioEl) { isPlaying ? audioEl.pause() : audioEl.play(); }
  else if (ytPlayer?.getPlayerState) { isPlaying ? ytPlayer.pauseVideo() : ytPlayer.playVideo(); }
}

function updatePlayBtn() {
  const cls = isPlaying ? "fa-solid fa-pause" : "fa-solid fa-play";
  $("#btnPlay i").className = cls;
  $("#npfPlay i").className = cls;
}

function updateLikeBtn(id) {
  const liked2 = liked.has(id);
  $("#btnLike")?.classList?.toggle("liked", liked2);
  $("#npfLike")?.classList?.toggle("liked", liked2);
}

function updateMiniEq() {
  $("#miniEq").classList.toggle("playing", isPlaying);
}

// ── Queue ──────────────────────────────────────────────────────────────────
function renderQueue() {
  const list = $("#queueList");
  if (!list || queue.length === 0) {
    if (list) list.innerHTML = '<div class="queue-empty"><i class="fa-solid fa-music"></i><p>Queue is empty</p></div>';
    return;
  }
  
  list.innerHTML = queue.map((s, i) => `
    <div class="queue-item${i === queueIdx ? ' active' : ''}" data-idx="${i}">
      <span class="qi-idx">${i + 1}</span>
      <img src="${s.thumbnail || FALLBACK_IMG}" alt="" class="queue-thumb">
      <div class="qi-info"><div class="qi-title">${s.title}</div><div class="qi-artist">${s.artist}</div></div>
    </div>`).join("");
  // Attach image error handlers for queue thumbnails
  list.querySelectorAll(".queue-thumb").forEach(img => {
    img.addEventListener("error", () => handleImageError(img));
  });
  
  list.querySelectorAll(".queue-item").forEach(el => el.addEventListener("click", () => playSong(parseInt(el.dataset.idx))));
  const active = list.querySelector(".queue-item.active");
  if (active) active.scrollIntoView({ block: "center", behavior: "smooth" });
}

// ── Progress ───────────────────────────────────────────────────────────────
function startProgress() { useAudioEl = false; stopProgress(); progressTimer = setInterval(() => { if (!ytPlayer?.getDuration) return; const d = ytPlayer.getDuration(), c = ytPlayer.getCurrentTime(); if (d > 0) updateProgressUI(c, d); }, 500); }
function startProgressAudio() { stopProgress(); progressTimer = setInterval(() => { const d = audioEl.duration, c = audioEl.currentTime; if (d && isFinite(d)) updateProgressUI(c, d); }, 500); }
function stopProgress() { if (progressTimer) { clearInterval(progressTimer); progressTimer = null; } }

function updateProgressUI(cur, dur) {
  const pct = (cur / dur) * 100;
  $("#progressBar").value = pct * 10;
  $("#progressFill").style.width = pct + "%";
  $("#timeCurrent").textContent = fmtTime(cur);
  $("#timeDuration").textContent = fmtTime(dur);
  $("#npfProgress").value = pct * 10;
  $("#npfProgressFill").style.width = pct + "%";
  $("#npfTimeCurrent").textContent = fmtTime(cur);
  $("#npfTimeDuration").textContent = fmtTime(dur);
}

// ── Audio Events ───────────────────────────────────────────────────────────
audioEl.addEventListener("ended", handleEnded);
audioEl.addEventListener("play", () => { isPlaying = true; updatePlayBtn(); startProgressAudio(); updateMiniEq(); });
audioEl.addEventListener("pause", () => { if (useAudioEl) { isPlaying = false; updatePlayBtn(); updateMiniEq(); } });

// ── Controls ───────────────────────────────────────────────────────────────
$("#btnPlay").addEventListener("click", togglePlay);
$("#btnPrev").addEventListener("click", playPrev);
$("#btnNext").addEventListener("click", playNext);
$("#npfPlay").addEventListener("click", togglePlay);
$("#npfPrev").addEventListener("click", playPrev);
$("#npfNext").addEventListener("click", playNext);

function seekTo(val) {
  if (useAudioEl && audioEl.duration) audioEl.currentTime = (val / 1000) * audioEl.duration;
  else if (ytPlayer?.getDuration) ytPlayer.seekTo((val / 1000) * ytPlayer.getDuration(), true);
}
$("#progressBar").addEventListener("input", () => seekTo(parseInt($("#progressBar").value)));
$("#npfProgress").addEventListener("input", () => seekTo(parseInt($("#npfProgress").value)));

function setVolume(v) {
  if (ytPlayer?.setVolume) ytPlayer.setVolume(v);
  audioEl.volume = v / 100;
  $("#volumeIcon").className = v === 0 ? "fa-solid fa-volume-xmark" : v < 40 ? "fa-solid fa-volume-low" : "fa-solid fa-volume-high";
}
$("#volumeBar").addEventListener("input", () => setVolume(parseInt($("#volumeBar").value)));

// shuffle
function toggleShuffle() { shuffleOn = !shuffleOn; $("[id='btnShuffle'],#npfShuffle").forEach(el => el?.classList.toggle("active", shuffleOn)); }
$("#btnShuffle").addEventListener("click", toggleShuffle);
$("#npfShuffle").addEventListener("click", toggleShuffle);

// repeat
function cycleRepeat() {
  repeatMode = (repeatMode + 1) % 3;
  $$("[id='btnRepeat'],#npfRepeat").forEach(el => {
    if (!el) return;
    el.classList.toggle("active", repeatMode > 0);
    el.innerHTML = repeatMode === 2 ? '<i class="fa-solid fa-repeat"></i><span style="font-size:.5rem;position:absolute;bottom:2px;right:2px">1</span>' : '<i class="fa-solid fa-repeat"></i>';
    if (repeatMode === 2) el.style.position = "relative";
  });
}
$("#btnRepeat").addEventListener("click", cycleRepeat);
$("#npfRepeat").addEventListener("click", cycleRepeat);

// queue toggle
$("#btnQueue").addEventListener("click", () => { $("#queuePanel").classList.toggle("open"); renderQueue(); });
$("#npfQueue").addEventListener("click", () => { $("#queuePanel").classList.toggle("open"); renderQueue(); });
$("#closeQueue").addEventListener("click", () => $("#queuePanel").classList.remove("open"));

// like
function toggleLike() {
  if (queueIdx < 0) return;
  const id = queue[queueIdx].id;
  liked.has(id) ? liked.delete(id) : liked.add(id);
  saveLiked(); updateLikeBtn(id);
}
$("#btnLike")?.addEventListener("click", toggleLike);
$("#npfLike")?.addEventListener("click", toggleLike);

// volume mute
let lastVol = 80;
$("#btnVolume").addEventListener("click", () => {
  const bar = $("#volumeBar");
  parseInt(bar.value) > 0 ? (lastVol = parseInt(bar.value), bar.value = 0) : (bar.value = lastVol);
  bar.dispatchEvent(new Event("input"));
});

// ── Now Playing Full Screen ────────────────────────────────────────────────
$("#playerLeft").addEventListener("click", () => {
  if (queueIdx < 0) return;
  $("#nowPlayingFull").classList.add("open");
  if (queue[queueIdx]?.thumbnail) {
    $("#npfBg").style.backgroundImage = `url(${queue[queueIdx].thumbnail})`;
  }
});
$("#npfClose").addEventListener("click", () => $("#nowPlayingFull").classList.remove("open"));
$("#npfArtist").addEventListener("click", () => {
  if (queueIdx >= 0) { doSearch(queue[queueIdx].artist); $("#nowPlayingFull").classList.remove("open"); }
});

// clear history
$("#clearHistory")?.addEventListener("click", () => { history = []; saveHistory(); renderHistory(); });

// deploy to github
$("#deployBtn")?.addEventListener("click", async () => {
  const btn = $("#deployBtn");
  const originalText = btn.innerHTML;
  btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Deploying...</span>';
  btn.disabled = true;
  
  try {
    // Create a deployment info modal or notification
    const repoName = prompt("Enter GitHub repository name (e.g., my-aura-player):", "aura-music-player");
    if (!repoName) {
      btn.innerHTML = originalText;
      btn.disabled = false;
      return;
    }
    
    const username = prompt("Enter your GitHub username:");
    if (!username) {
      btn.innerHTML = originalText;
      btn.disabled = false;
      return;
    }
    
    // Show instructions
    alert(`To deploy Aura to GitHub:\n\n1. Initialize git in your project folder:\n   cd /workspace/Aura\n   git init\n   git add .\n   git commit -m "Initial commit"\n\n2. Create a new repository on GitHub: https://github.com/new\n   Repository name: ${repoName}\n\n3. Link and push:\n   git remote add origin https://github.com/${username}/${repoName}.git\n   git branch -M main\n   git push -u origin main\n\n4. Deploy to GitHub Pages:\n   - Go to Settings > Pages\n   - Select "main" branch and "/ (root)"\n   - Your app will be live at: https://${username}.github.io/${repoName}/`);
    
  } catch (e) {
    console.error("Deploy error:", e);
    alert("Failed to deploy. Please try manually.");
  } finally {
    btn.innerHTML = originalText;
    btn.disabled = false;
  }
});

// ── Interactive Features ───────────────────────────────────────────────────

// Theme Toggle
let darkMode = true;
$("#themeToggle").addEventListener("click", () => {
  darkMode = !darkMode;
  const icon = $("#themeToggle i");
  if (darkMode) {
    document.documentElement.style.setProperty("--bg", "#000");
    document.documentElement.style.setProperty("--text", "#fff");
    icon.className = "fa-solid fa-moon";
  } else {
    document.documentElement.style.setProperty("--bg", "#f8fafc");
    document.documentElement.style.setProperty("--text", "#1e293b");
    icon.className = "fa-solid fa-sun";
  }
  // Animate background transition
  $("#bgGradient").style.animation = "none";
  setTimeout(() => { $("#bgGradient").style.animation = ""; }, 10);
});

// Now Playing Mini Click - Open Full Player
$("#nowMini").addEventListener("click", () => {
  if (currentVideoId) {
    $("#nowPlayingFull").classList.add("open");
  }
});

// Sleep Timer
let sleepTimer = null;
$("#sleepTimerBtn").addEventListener("click", () => {
  if (sleepTimer) {
    clearTimeout(sleepTimer);
    sleepTimer = null;
    showToast("Sleep timer cancelled");
    $("#sleepTimerBtn i").className = "fa-solid fa-moon";
  } else {
    const minutes = 30;
    sleepTimer = setTimeout(() => {
      if (isPlaying) togglePlay();
      showToast("Good night! Music paused");
    }, minutes * 60 * 1000);
    showToast(`Sleep timer set for ${minutes} minutes`);
    $("#sleepTimerBtn i").className = "fa-solid fa-check";
  }
});

// Share Feature
$("#shareBtn").addEventListener("click", async () => {
  if (!currentVideoId) {
    showToast("Nothing playing to share");
    return;
  }
  const song = queue[queueIdx];
  const shareData = {
    title: song.title,
    text: `Listening to ${song.title} by ${song.artist} on Aura`,
    url: window.location.origin
  };
  
  try {
    if (navigator.share) {
      await navigator.share(shareData);
    } else {
      await navigator.clipboard.writeText(`${shareData.text}\n${shareData.url}`);
      showToast("Link copied to clipboard!");
    }
  } catch (err) {
    console.log("Share cancelled");
  }
});

// Settings Modal
const settingsModal = $(\"#settingsModal\");
$(\"#settingsBtn\").addEventListener(\"click\", () => {
  settingsModal.classList.remove(\"hidden\");
});
$(\"#closeSettings\").addEventListener(\"click\", () => {
  settingsModal.classList.add(\"hidden\");
});
settingsModal.addEventListener(\"click\", (e) => {
  if (e.target === settingsModal) settingsModal.classList.add(\"hidden\");
});

// Visualizer and Audio Effects
let visualizerMode = \"none\";
let audioEffect = \"normal\";
let visualizerSensitivity = 50;

$(\"#visualizerType\")?.addEventListener(\"change\", (e) => {
  visualizerMode = e.target.value;
  localStorage.setItem(\"aura_visualizer\", visualizerMode);
  showToast(`Visualizer: ${visualizerMode}`);
});

$(\"#audioEffect\")?.addEventListener(\"change\", (e) => {
  audioEffect = e.target.value;
  localStorage.setItem(\"aura_audioeffect\", audioEffect);
  applyAudioEffect(audioEffect);
  showToast(`Audio Effect: ${getEffectName(audioEffect)}`);
});

$(\"#visualizerSensitivity\")?.addEventListener(\"input\", (e) => {
  visualizerSensitivity = parseInt(e.target.value);
  localStorage.setItem(\"aura_sensitivity\", visualizerSensitivity);
});

function getEffectName(effect) {
  const names = {
    normal: \"Normal\",
    \"8d\": \"8D Audio\",
    bass: \"Bass Boost\",
    treble: \"Treble Boost\",
    vocal: \"Vocal Enhance\",
    ambient: \"Ambient\"
  };
  return names[effect] || effect;
}

function applyAudioEffect(effect) {
  // Audio effect simulation via Web Audio API would go here
  // For now, we store the preference
  console.log(\"Applying audio effect:\", effect);
}

// Load saved settings on startup
function loadSettings() {
  const savedVisualizer = localStorage.getItem(\"aura_visualizer\");
  const savedEffect = localStorage.getItem(\"aura_audioeffect\");
  const savedSensitivity = localStorage.getItem(\"aura_sensitivity\");
  
  if (savedVisualizer) {
    visualizerMode = savedVisualizer;
    $(\"#visualizerType\").value = savedVisualizer;
  }
  if (savedEffect) {
    audioEffect = savedEffect;
    $(\"#audioEffect\").value = savedEffect;
  }
  if (savedSensitivity) {
    visualizerSensitivity = parseInt(savedSensitivity);
    $(\"#visualizerSensitivity\").value = savedSensitivity;
  }
}

// Playback Settings
$(\"#autoplayToggle\")?.addEventListener(\"change\", (e) => {
  localStorage.setItem(\"aura_autoplay\", e.target.checked);
  showToast(`Autoplay: ${e.target.checked ? \"On\" : \"Off\"}`);
});

$(\"#crossfadeToggle\")?.addEventListener(\"change\", (e) => {
  localStorage.setItem(\"aura_crossfade\", e.target.checked);
  showToast(`Crossfade: ${e.target.checked ? \"On\" : \"Off\"}`);
});

$(\"#qualitySelect\")?.addEventListener(\"change\", (e) => {
  localStorage.setItem(\"aura_quality\", e.target.value);
  showToast(`Quality: ${e.target.options[e.target.selectedIndex].text}`);
});

// Display Settings
$(\"#themeSelect\")?.addEventListener(\"change\", (e) => {
  localStorage.setItem(\"aura_theme\", e.target.value);
  applyTheme(e.target.value);
});

$(\"#animationsToggle\")?.addEventListener(\"change\", (e) => {
  localStorage.setItem(\"aura_animations\", e.target.checked);
  document.body.style.setProperty(\"--animations\", e.target.checked ? \"1\" : \"0\");
});

function applyTheme(theme) {
  if (theme === \"light\") {
    document.documentElement.style.setProperty(\"--bg\", \"#f5f5f5\");
    document.documentElement.style.setProperty(\"--text\", \"#1a1a1a\");
  } else {
    document.documentElement.style.setProperty(\"--bg\", \"#000\");
    document.documentElement.style.setProperty(\"--text\", \"#fff\");
  }
}

// Initialize settings on load
loadSettings();

// Toast Notification System
function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast-notification";
  toast.innerHTML = `<i class="fa-solid fa-bell"></i><span>${message}</span>`;
  document.body.appendChild(toast);
  
  // Trigger animation
  setTimeout(() => toast.classList.add("show"), 10);
  
  // Remove after 3 seconds
  setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.remove(), 300);
  }, 3000);
}

// Profile Section Click Animation
$("#profileSection").addEventListener("click", () => {
  const avatar = $("#profileSection .profile-avatar");
  avatar.style.animation = "none";
  setTimeout(() => {
    avatar.style.animation = "";
  }, 10);
  showToast("Welcome back, Music Lover! 🎶");
});

// Add toast styles dynamically
const toastStyles = document.createElement("style");
toastStyles.textContent = `
  .toast-notification {
    position: fixed;
    bottom: 100px;
    left: 50%;
    transform: translateX(-50%) translateY(20px);
    background: rgba(30, 30, 35, 0.95);
    backdrop-filter: blur(12px);
    border: 1px solid rgba(168, 85, 247, 0.3);
    border-radius: 12px;
    padding: 12px 24px;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 0.88rem;
    font-weight: 500;
    color: #fff;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
    opacity: 0;
    visibility: hidden;
    transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1);
    z-index: 10000;
  }
  .toast-notification.show {
    opacity: 1;
    visibility: visible;
    transform: translateX(-50%) translateY(0);
  }
  .toast-notification i {
    color: #a855f7;
    font-size: 1rem;
  }
`;
document.head.appendChild(toastStyles);

// ── Keyboard ───────────────────────────────────────────────────────────────
document.addEventListener("keydown", e => {
  if (e.target.tagName === "INPUT") return;
  if (e.code === "Space") { e.preventDefault(); togglePlay(); }
  if (e.code === "ArrowRight" && e.shiftKey) playNext();
  if (e.code === "ArrowLeft" && e.shiftKey) playPrev();
  if (e.code === "Escape") $("#nowPlayingFull").classList.remove("open");
});

// ── Init ───────────────────────────────────────────────────────────────────
updateGreeting();
loadTrending();
renderQueue();
updateNavArrows();
