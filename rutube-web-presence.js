registerParser({
  id: "vicdavis_rutube.ru_Lio",
  domain: "rutube.ru",
  authors: ["Vic Davis"],
  authorsLinks: ["https://github.com/VicDavis"],
  title: "RUTUBE",
  version: "1.0.2",
  description: "",
  lastUpdated: "1798305011324",
  mode: "watch",
  watchAutoDetect: "disable",
  category: ["video"],
  urlPatterns: [/.*/],
  fn: async function () {
    let title = "";
    let artist = "";
    let image = "";
    let source = "";
    let link = "";
    let timePassed = null;
    let duration = null;
    let buttons = [];
    let isPlaying = false;

    (function () {
      const PAUSE_HOLD_MS = 1200000; // 20 минут держим статус "На паузе"
      const STRIP_REGEX = /\s*(?:\(.*$|\x5b.*$|\x7b.*$|(?:-|–|—|\|)\s*(?:смотреть|онлайн|rutube|бесплатно).*$)/i;

      // Web Presence закрепляет статус за одной вкладкой и еще 30 секунд не пускает другую.
      // Поэтому вкладки RUTUBE сообщают друг другу, какой фильм запущен последним,
      // и все показывают именно его. Чья вкладка закреплена, уже не важно.
      const SHARED_KEY = "__rutubeWpNow";
      const SEEN_KEY = "__rutubeWpSeen";
      const HIDE_MS = 5000; // столько ждем, не откроют ли другую вкладку RUTUBE
      const SENT_KEY = "__rutubeWpSent";
      const PLAYING_TTL_MS = 20000; // играющая вкладка молчит дольше: значит, ее уже нет
      const PAUSED_TTL_MS = 180000; // скрытая вкладка на паузе просыпается примерно раз в минуту

      // Показывала ли эта вкладка статус. Помним и после перехода на другую страницу RUTUBE
      function wasSentBeforeReload() {
        try {
          return sessionStorage.getItem(SENT_KEY) === "1";
        } catch {
          return false;
        }
      }

      function setSent(value) {
        if (st.sent === value) return;
        st.sent = value;
        try {
          if (value) sessionStorage.setItem(SENT_KEY, "1");
          else sessionStorage.removeItem(SENT_KEY);
        } catch {}
      }

      const st = (window.__rutubeWp = window.__rutubeWp || {
        tabId: Math.random().toString(36).slice(2) + Date.now().toString(36),
        lastId: "",
        pausedAt: null,
        lastTime: null,
        lastMoveAt: Date.now(),
        lastNativePaused: false,
        wasPlaying: false,
        sent: wasSentBeforeReload(),
        lastRun: 0,
        boundVideos: new WeakSet(),
        thumbs: {},
        titles: {},
        fetching: {},
        lastTry: {},
      });

      // Внеочередной запуск скрипта: не ждем следующего круга опроса
      st.run = typeof updateTrackData === "function" ? () => updateTrackData() : null;

      function readShared() {
        try {
          const rec = JSON.parse(localStorage.getItem(SHARED_KEY));
          if (!rec || typeof rec.ts !== "number") return null;
          if (Date.now() - rec.ts > (rec.playing ? PLAYING_TTL_MS : PAUSED_TTL_MS)) return null;
          if (!rec.playing && Date.now() - rec.pausedAt > PAUSE_HOLD_MS) return null;
          return rec;
        } catch {
          return null;
        }
      }

      function writeShared(rec) {
        try {
          localStorage.setItem(SHARED_KEY, JSON.stringify({ ...rec, tab: st.tabId, ts: Date.now() }));
        } catch {}
      }

      function dropShared() {
        try {
          const rec = JSON.parse(localStorage.getItem(SHARED_KEY));
          if (rec && rec.tab === st.tabId) localStorage.removeItem(SHARED_KEY);
        } catch {}
      }

      // Видит ли пользователь RUTUBE. Вкладка на виду отмечается при каждом запуске скрипта
      function siteSeen(now) {
        let seen = null;
        try {
          seen = JSON.parse(localStorage.getItem(SEEN_KEY));
        } catch {}
        if (!document.hidden) {
          st.hiddenAt = 0;
          try {
            localStorage.setItem(SEEN_KEY, JSON.stringify({ tab: st.tabId, ts: now }));
          } catch {}
          return true;
        }
        if (seen && seen.tab === st.tabId) {
          try {
            localStorage.removeItem(SEEN_KEY);
          } catch {}
          seen = null;
        }
        if (!st.hiddenAt) {
          st.hiddenAt = now;
          if (st.run) setTimeout(st.run, HIDE_MS + 50);
        }
        return now - st.hiddenAt < HIDE_MS || now - ((seen && seen.ts) || 0) < 15000;
      }

      if (!st.bound) {
        st.bound = true;
        window.addEventListener("storage", (e) => {
          if (e.key === SHARED_KEY && st.sent && st.run) st.run();
        });
        document.addEventListener("visibilitychange", () => {
          if (st.run) st.run();
        });
        window.addEventListener("pagehide", dropShared);
      }

      function bindVideo(v) {
        if (st.boundVideos.has(v)) return;
        st.boundVideos.add(v);
        v.addEventListener("play", () => {
          if (st.run) st.run();
        });
        v.addEventListener("timeupdate", () => {
          if (st.run && Date.now() - st.lastRun > 3000) st.run();
        });
      }

      function capitalizeFirst(str) {
        const s = String(str || "").trim();
        if (!s) return "";
        return s.charAt(0).toUpperCase() + s.slice(1);
      }

      function cleanMeta(raw) {
        const normalized = String(raw || "").replace(/\s+/g, " ").trim();
        const parenMatch = normalized.match(/\(([^()]{1,48})\)/);
        const parenInfo = parenMatch ? capitalizeFirst(parenMatch[1]) : "";
        const cleaned = normalized
          .replace(STRIP_REGEX, "")
          .replace(/[\s\-–—|:]+$/, "")
          .trim();
        return {
          cleanTitle: cleaned || normalized,
          parenInfo: parenInfo,
        };
      }

      function getAllVideos() {
        const found = [];
        const seen = new Set();
        const push = (el) => {
          if (el && el.tagName === "VIDEO" && !seen.has(el)) {
            seen.add(el);
            found.push(el);
          }
        };
        document.querySelectorAll("video").forEach(push);
        const walkShadow = (root) => {
          if (!root || !root.querySelectorAll) return;
          root.querySelectorAll("*").forEach((el) => {
            if (el.shadowRoot) {
              el.shadowRoot.querySelectorAll("video").forEach(push);
              walkShadow(el.shadowRoot);
            }
          });
        };
        walkShadow(document);
        return found;
      }

      function pickMainVideo() {
        const videos = getAllVideos();
        if (!videos.length) return null;
        if (videos.length === 1) return videos[0];

        let best = null;
        let bestScore = -1;
        for (const v of videos) {
          const rect = v.getBoundingClientRect();
          const area = Math.max(0, rect.width) * Math.max(0, rect.height);
          const hasDuration = Number.isFinite(v.duration) && v.duration > 0;
          const visible = rect.width >= 100 && rect.height >= 100;
          const score =
            (visible ? 1e9 : 0) +
            (hasDuration ? 1e8 : 0) +
            (v.currentSrc ? 1e7 : 0) +
            Math.min(area, 1e7);
          if (score > bestScore) {
            bestScore = score;
            best = v;
          }
        }
        return best;
      }

      // Что происходит в этой вкладке: фильм играет, стоит на паузе или его нет (null)
      function readOwnFilm(now) {
        const idMatch = location.pathname.match(/^\/video\/([0-9a-fA-F]{32})\/?$/);
        const video = pickMainVideo();
        if (!idMatch || !video) {
          st.lastId = "";
          st.pausedAt = null;
          st.lastTime = null;
          st.lastNativePaused = false;
          return null;
        }

        bindVideo(video);

        const videoId = idMatch[1].toLowerCase();
        if (st.lastId !== videoId) {
          st.lastId = videoId;
          st.pausedAt = null;
          st.lastTime = null;
          st.lastMoveAt = now;
          st.lastNativePaused = false;
          st.wasPlaying = false;
        }

        // Название и обложка с RUTUBE. Если не ответил, повторяем не чаще раза в минуту
        if (!st.thumbs[videoId] && !st.fetching[videoId] && now - (st.lastTry[videoId] || 0) > 60000) {
          st.fetching[videoId] = true;
          st.lastTry[videoId] = now;
          fetch("https://rutube.ru/api/video/" + videoId + "/")
            .then((r) => (r.ok ? r.json() : null))
            .then((data) => {
              if (!data) return;
              if (data.thumbnail_url) st.thumbs[videoId] = data.thumbnail_url;
              if (data.title) st.titles[videoId] = data.title;
            })
            .catch(() => {})
            .finally(() => {
              st.fetching[videoId] = false;
            });
        }

        const { cleanTitle, parenInfo } = cleanMeta(st.titles[videoId] || document.title || "");
        const ogMeta = document.querySelector('meta[property="og:image"]');
        const ogImage = ogMeta && ogMeta.content ? ogMeta.content : "";

        const curTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        const nativePaused = Boolean(video.paused || video.ended);

        if (st.lastNativePaused && !nativePaused) st.lastMoveAt = now;
        st.lastNativePaused = nativePaused;

        if (st.lastTime === null || Math.abs(curTime - st.lastTime) > 0.15) {
          st.lastTime = curTime;
          st.lastMoveAt = now;
        }

        const stalledWhileReady =
          !video.seeking && video.readyState >= 3 && now - st.lastMoveAt > 6000;
        const paused = nativePaused || stalledWhileReady;

        if (!paused) st.pausedAt = null;
        else if (st.pausedAt === null) st.pausedAt = now;
        if (paused && now - st.pausedAt > PAUSE_HOLD_MS) return null;

        return {
          title: cleanTitle,
          info: parenInfo || "Фильм",
          image: st.thumbs[videoId] || ogImage || "",
          link: "https://rutube.ru/video/" + videoId + "/",
          playing: !paused,
          pausedAt: st.pausedAt,
          time: curTime,
          duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
          ts: now,
        };
      }

      const now = Date.now();
      st.lastRun = now;

      const own = readOwnFilm(now);
      const ownPlaying = Boolean(own && own.playing);
      const justStarted = ownPlaying && !st.wasPlaying;
      st.wasPlaying = ownPlaying;

      // Главный фильм тот, который запустили последним. Пауза чужое воспроизведение не перебивает
      const shared = readShared();
      const sharedIsOther = Boolean(shared && shared.tab !== st.tabId);
      let show = null;

      if (own && (justStarted || !sharedIsOther || (ownPlaying && !shared.playing))) {
        writeShared(own);
        show = own;
      } else {
        if (!own) dropShared();
        // Вкладка, которая уже показывала статус, продолжает, но с главным фильмом
        if (sharedIsOther && (st.sent || ownPlaying)) show = shared;
      }

      // Пауза держит статус, пока на виду хоть одна вкладка RUTUBE. Иначе Web Presence
      // не покажет видео с другого сайта
      const seen = siteSeen(now);
      if (show && !show.playing && !seen) show = null;

      if (!show) {
        const wasSent = st.sent;
        setSent(false);
        if (wasSent && typeof clearActivity === "function") clearActivity();
        return;
      }

      setSent(true);
      isPlaying = true;
      source = "RUTUBE";
      title = show.title;
      artist = show.playing ? show.info : "На паузе";
      image = show.image;
      link = show.link;

      if (show.playing) {
        const position = show.time + (now - show.ts) / 1000;
        timePassed = Math.floor(show.duration ? Math.min(position, show.duration) : position);
        duration = show.duration ? Math.floor(show.duration) : null;
      }
    })();
  },
});
