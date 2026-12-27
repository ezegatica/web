// when clicking any image, open it in a new page
// (useful for images that are too big for the screen)

document.addEventListener('click', function (e) {
    if (e.target.tagName === 'IMG' && e.target.src) {
        try {
            const parsed = new URL(e.target.src, window.location.href);
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                window.open(parsed.href, '_blank', 'noopener,noreferrer');
            }
        } catch {
            // ignore invalid image URLs
        }
    }
}, false);