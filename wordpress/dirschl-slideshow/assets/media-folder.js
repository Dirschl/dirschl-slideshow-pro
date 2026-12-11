(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    document.querySelectorAll('.dirschl-folder-slideshow').forEach(slideshow => {
        const slides = Array.from(slideshow.querySelectorAll('.dirschl-folder-slideshow__slide'));
        if (slides.length < 2) return;

        const controls = slideshow.querySelector('.dirschl-folder-slideshow__controls');
        const toggle = controls.querySelector('.dirschl-folder-slideshow__toggle');
        const position = controls.querySelector('.dirschl-folder-slideshow__position');
        const delay = Number(slideshow.dataset.dsDelay);
        let index = 0;
        let timer;
        let playing = slideshow.dataset.dsAutoplay === '1' && !reducedMotion.matches;

        function updatePosition() {
            position.textContent = (index + 1) + ' / ' + slides.length;
            const nextImage = slides[(index + 1) % slides.length].querySelector('img');
            if (nextImage) nextImage.loading = 'eager';
        }

        function show(next) {
            slides[index].hidden = true;
            index = (next + slides.length) % slides.length;
            slides[index].hidden = false;
            updatePosition();
        }

        function schedule() {
            window.clearTimeout(timer);
            if (playing && !document.hidden) {
                timer = window.setTimeout(() => {
                    show(index + 1);
                    schedule();
                }, delay);
            }
        }

        function setPlaying(next) {
            playing = next;
            toggle.textContent = playing ? toggle.dataset.dsPause : toggle.dataset.dsPlay;
            position.setAttribute('aria-live', playing ? 'off' : 'polite');
            schedule();
        }

        toggle.addEventListener('click', () => setPlaying(!playing));
        controls.querySelector('.dirschl-folder-slideshow__previous').addEventListener('click', () => {
            setPlaying(false);
            show(index - 1);
        });
        controls.querySelector('.dirschl-folder-slideshow__next').addEventListener('click', () => {
            setPlaying(false);
            show(index + 1);
        });
        document.addEventListener('visibilitychange', schedule);
        controls.hidden = false;
        updatePosition();
        setPlaying(playing);
    });
})();
