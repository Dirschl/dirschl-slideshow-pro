(() => {
  const single = document.getElementById("sp-download-file");
  if (single) {
    single.click();
    return;
  }

  const client = window.SlideshowProClient;
  const button = document.getElementById("sp-download-folder");
  const fallback = document.getElementById("sp-download-fallback");
  const status = document.getElementById("sp-download-progress");
  if (!button || !client?.canUseDirectoryPicker()) {
    if (fallback) fallback.hidden = false;
    return;
  }

  const data = JSON.parse(document.getElementById("sp-download-data").textContent);
  if (fallback) fallback.hidden = true;
  button.hidden = false;
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await client.downloadVerifiedOriginals(data, status);
    } catch (error) {
      status.textContent = error.name === "AbortError"
        ? "Die Ordnerauswahl wurde abgebrochen."
        : error.message;
    } finally {
      button.disabled = false;
    }
  });
})();
