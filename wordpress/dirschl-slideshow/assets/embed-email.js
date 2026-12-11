(() => {
  const credentialPattern = /^[A-Za-z0-9]{64}$/;
  const slugPattern = /^[a-z0-9][a-z0-9-]{0,190}$/;
  const storage = new Map();

  function read(slug) {
    if (storage.has(slug)) return storage.get(slug);
    try {
      const value = JSON.parse(sessionStorage.getItem("sp-gallery-access:" + slug) || "null");
      storage.set(slug, value);
      return value;
    } catch (_) {
      return null;
    }
  }

  function remember(slug, value) {
    storage.set(slug, value);
    try {
      if (value) sessionStorage.setItem("sp-gallery-access:" + slug, JSON.stringify(value));
      else sessionStorage.removeItem("sp-gallery-access:" + slug);
    } catch (_) {}
    if (value) document.dispatchEvent(new CustomEvent("slideshow-pro-gallery-access", { detail: { slug } }));
  }

  window.SlideshowProGalleryAccess = { read, remember };
  const galleries = [...document.querySelectorAll("[data-dmg-private][data-sp-gallery]")];
  const frames = [...document.querySelectorAll(".slideshow-pro-frame[data-sp-slug]")].flatMap(wrapper => {
    const frame = wrapper.querySelector("iframe[src]");
    if (!frame) return [];
    const url = new URL(frame.src);
    return url.searchParams.has("sp_gallery_bridge") ? [{ frame, url, slug: wrapper.dataset.spSlug }] : [];
  });

  function sharesGallery(item) {
    return galleries.some(gallery => gallery.dataset.spGallery === item.slug && gallery.dataset.showOrigin === item.url.origin);
  }

  function resume(item, credential) {
    if (!credential) return;
    const session = typeof credential.session === "string" && credentialPattern.test(credential.session) ? credential.session : "";
    const token = typeof credential.token === "string" && credential.token.length <= 191 ? credential.token : "";
    const key = session || token;
    if (!key || item.resumedWith === key) return;
    item.resumedWith = key;
    const fragment = new URLSearchParams();
    if (session) fragment.set("sp_embed_session", session);
    if (token) fragment.set("sp_embed_access", token);
    const target = new URL(item.url.href);
    target.searchParams.set("sp_embed_resume", "1");
    target.hash = fragment.toString();
    item.frame.src = target.href;
  }

  document.addEventListener("slideshow-pro-gallery-access", event => {
    for (const item of frames) {
      if (item.slug === event.detail.slug && sharesGallery(item)) resume(item, read(item.slug));
    }
  });

  window.addEventListener("message", event => {
    const data = event.data;
    if (data?.type !== "sp-gallery-access") return;
    const item = frames.find(candidate => candidate.slug === data.slug && candidate.frame.contentWindow === event.source
      && candidate.url.origin === event.origin && sharesGallery(candidate));
    if (!item) return;
    if (typeof data.session === "string" && credentialPattern.test(data.session)) {
      item.resumedWith = data.session;
      remember(data.slug, { session: data.session });
    } else if (typeof data.access === "string" && data.access.length && data.access.length <= 191) {
      item.resumedWith = data.access;
      remember(data.slug, { token: data.access });
    }
  });

  const fragment = new URLSearchParams(location.hash.slice(1));
  const slug = fragment.get("sp_embed_slug");
  const session = fragment.get("sp_embed_session");
  const access = fragment.get("sp_embed_access");
  const matchingFrames = frames.filter(item => item.slug === slug && item.url.searchParams.has("sp_return_page"));
  const matchingGallery = galleries.some(gallery => gallery.dataset.spGallery === slug && gallery.dataset.dmgPrivate === "token_email");
  if (slugPattern.test(slug || "") && credentialPattern.test(session || "") && (matchingFrames.length || matchingGallery)) {
    history.replaceState(history.state, "", location.pathname + location.search);
    for (const item of matchingFrames) resume(item, { session, token: access });
    if (matchingGallery) remember(slug, { session });
  }

  for (const item of frames) {
    if (!sharesGallery(item)) continue;
    const request = () => item.frame.contentWindow?.postMessage({ type: "sp-gallery-access-request", slug: item.slug }, item.url.origin);
    item.frame.addEventListener("load", request);
    resume(item, read(item.slug));
    request();
  }
})();
