let devMode = false;
let updateProgressInterval = null;

function safeHttpUrl(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    try {
        const parsed = new URL(raw, window.location.origin);
        return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : null;
    } catch {
        return null;
    }
}

async function init() {
    if (updateProgressInterval) {
        clearInterval(updateProgressInterval);
    }
    const e_title = document.getElementById("sp_title");
    const e_artist = document.getElementById("sp_artist");
    const e_button = document.getElementById("sp_button");
    const e_button_link = document.getElementById("sp_button_link");
    const e_progress = document.getElementById("sp_progress");
    const e_cover = document.getElementById("sp_cover");
    const e_album = document.getElementById("sp_album");
    const e_features = document.getElementById("sp_features");

    const song = await getSong();

    const title = String(song.item.name ?? '');
    const artist = String(song.item.artists[0]?.name ?? '');
    const album = String(song.item.album.name ?? '');
    const albumArt = safeHttpUrl(song.item.album.images[2]?.url);
    const link = safeHttpUrl(song.item.external_urls?.spotify);
    const duration = Number(song.item.duration_ms) || 1;
    let progress = Number(song.progress_ms) || 0;
    const features = song.item.artists.slice(1) || [];

    e_title.textContent = title;
    e_artist.textContent = artist;
    if (albumArt) {
        const img = document.createElement('img');
        img.src = albumArt;
        img.alt = `${artist} - ${title}`;
        img.referrerPolicy = 'no-referrer';
        img.style.width = '100%';
        img.style.height = '100%';
        e_cover.replaceChildren(img);
    } else {
        e_cover.textContent = '';
    }
    e_album.textContent = album;
    if (link) {
        e_button.disabled = false;
        e_button_link.href = link;
        e_button_link.rel = 'noopener noreferrer';
    } else {
        e_button.disabled = true;
        e_button_link.removeAttribute('href');
    }
    e_features.textContent = '';
    if (features.length > 0) {
        features.forEach((feat, idx) => {
            if (idx > 0) e_features.appendChild(document.createTextNode(', '));
            const span = document.createElement('span');
            span.textContent = String(feat?.name ?? '');
            e_features.appendChild(span);
        });
    } else {
        e_features.textContent = '-';
    }
    e_progress.style.width = `${Math.min(100, Math.max(0, (progress / duration) * 100))}%`;
   
    if (song.is_playing) {
        updateProgressInterval = setInterval(() => {
            if (progress >= duration) {
                clearInterval(updateProgressInterval);
                setTimeout(() => {
                    init();
                }, 1000);
                return;
            }
            progress += 1000;
            e_progress.style.width = `${Math.min(100, Math.max(0, (progress / duration) * 100))}%`;
        }
        , 1000);
    }
}

async function getSong() {
    if (devMode) {
        const response = await fetch('./assets/scripts/spotify/mock.json');
        if (!response.ok) {
            throw new Error('Network response was not ok');
        }
        const data = await response.json();
        return data;

    }
    const song = await fetch('https://walter.eze.net.ar/raw', {
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json'
        }
    }).then(response => response.json());
    if (!song) {
        throw new Error('No song found');
    }
    return song;

}