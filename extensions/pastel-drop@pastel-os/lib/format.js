export function formatUptime(sec) {
    if (sec < 60) return `${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h}h ${min % 60}m`;
    return `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function formatKb(kb) {
    if (kb < 1024) return `${kb} KB`;
    if (kb < 1024 * 1024) return `${Math.round(kb / 1024)} MB`;
    return `${(kb / 1024 / 1024).toFixed(1)} GB`;
}

export function shortPath(path, home) {
    if (home && path === home) return '~';
    if (home && path.startsWith(`${home}/`)) return `~${path.slice(home.length)}`;
    return path;
}
