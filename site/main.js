// Spindle landing page: pick the right download for this visitor and show the latest release.
// The page works without this script; every download link already points at the latest release.
(() => {
  "use strict";

  // The GitHub repository that publishes the release builds (also used in index.html links).
  const REPO = "QuiteFrosty/Spindle";

  const ASSETS = {
    windows: "Spindle-windows-x64.zip",
    mac: "Spindle-macos-arm64.tar.gz",
    linux: "Spindle-linux-x64.tar.gz",
  };
  const LABELS = { windows: "Download for Windows", mac: "Download for Mac", linux: "Download for Linux" };
  const latestUrl = (name) => `https://github.com/${REPO}/releases/latest/download/${name}`;

  function detectOS() {
    const ua = navigator.userAgent || "";
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "";
    const s = `${platform} ${ua}`;
    if (/android|iphone|ipad|ipod/i.test(s)) return "mobile";
    if (/mac/i.test(s)) return navigator.maxTouchPoints > 1 ? "mobile" : "mac"; // iPadOS reports "MacIntel"
    if (/cros/i.test(s)) return "other";
    if (/win/i.test(s)) return "windows";
    if (/linux|x11/i.test(s)) return "linux";
    return "other";
  }

  const os = detectOS();
  const primary = document.getElementById("primary-download");
  const primaryLabel = document.getElementById("primary-label");
  const fineprint = document.getElementById("release-line");

  if (ASSETS[os]) {
    primary.href = latestUrl(ASSETS[os]);
    primaryLabel.textContent = LABELS[os];
    const card = document.querySelector(`.dl-card[data-os="${os}"]`);
    if (card) card.classList.add("is-you");
  } else if (os === "mobile") {
    primaryLabel.textContent = "Get it for your computer";
    fineprint.textContent = "Spindle is a desktop app for Windows, macOS and Linux.";
  }

  // ---------------------------------------------------------------- latest release
  const fmtSize = (bytes) => `${Math.round(bytes / 1e6)} MB`;
  const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

  function showRelease(rel) {
    if (!rel || !rel.tag_name) return;
    const v = rel.tag_name;
    const when = rel.published_at ? fmtDate(rel.published_at) : "";
    fineprint.textContent = os === "mobile"
      ? fineprint.textContent
      : `Version ${v.replace(/^v/, "")}${when ? ` · ${when}` : ""} · free, no account`;

    const detail = document.getElementById("release-detail");
    detail.textContent = `Latest version: ${v.replace(/^v/, "")}${when ? `, released ${when}` : ""}. `;
    const notes = document.createElement("a");
    notes.href = rel.html_url;
    notes.textContent = "What's new";
    detail.append(notes);

    for (const a of rel.assets || []) {
      document.querySelectorAll(`[data-size-for="${a.name}"]`).forEach((el) => { el.textContent = `${a.name} · ${fmtSize(a.size)}`; });
      document.querySelectorAll(`a[data-asset="${a.name}"]`).forEach((el) => { el.href = a.browser_download_url; });
      if (ASSETS[os] === a.name) {
        primary.href = a.browser_download_url;
      }
    }
  }

  const CACHE_KEY = `spindle-release:${REPO}`;
  try {
    const cached = JSON.parse(sessionStorage.getItem(CACHE_KEY) || "null");
    if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
      showRelease(cached.rel);
    } else {
      fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
        .then((r) => (r.ok ? r.json() : null))
        .then((rel) => {
          if (!rel) return;
          const slim = {
            tag_name: rel.tag_name, published_at: rel.published_at, html_url: rel.html_url,
            assets: (rel.assets || []).map((a) => ({ name: a.name, size: a.size, browser_download_url: a.browser_download_url })),
          };
          sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), rel: slim }));
          showRelease(slim);
        })
        .catch(() => { /* offline or rate-limited: the static links still work */ });
    }
  } catch (_) { /* storage blocked: skip the release details */ }

  // ---------------------------------------------------------------- copy buttons
  document.querySelectorAll(".copy").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const code = btn.parentElement.querySelector("code");
      try {
        await navigator.clipboard.writeText(code.textContent);
        btn.textContent = "Copied";
      } catch (_) {
        const range = document.createRange();
        range.selectNodeContents(code);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        btn.textContent = "Selected";
      }
      setTimeout(() => { btn.textContent = "Copy"; }, 1600);
    });
  });
})();
