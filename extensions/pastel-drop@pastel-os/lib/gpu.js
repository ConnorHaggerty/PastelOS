import {listDir, readTextOr} from './fs.js';

const toInt = text => {
    if (text === null) return null;
    const n = Number.parseInt(text.trim(), 10);
    return Number.isFinite(n) ? n : null;
};

export async function findGpuDevice(drmRoot) {
    let names;
    try {
        names = await listDir(drmRoot);
    } catch {
        return null;
    }
    const cards = names.filter(n => /^card\d+$/.test(n))
        .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
    for (const card of cards) {
        const dev = `${drmRoot}/${card}/device`;
        if (toInt(await readTextOr(`${dev}/gpu_busy_percent`)) !== null) return dev;
    }
    return null;
}

export async function readGpu(dev) {
    const busy = toInt(await readTextOr(`${dev}/gpu_busy_percent`));
    if (busy === null) return null;
    const [used, total] = await Promise.all([
        readTextOr(`${dev}/mem_info_vram_used`), readTextOr(`${dev}/mem_info_vram_total`),
    ]);
    let tempC = null;
    try {
        const hw = (await listDir(`${dev}/hwmon`)).find(n => n.startsWith('hwmon'));
        const milli = hw ? toInt(await readTextOr(`${dev}/hwmon/${hw}/temp1_input`)) : null;
        tempC = milli === null ? null : milli / 1000;
    } catch {
        tempC = null;
    }
    return {busyPct: busy, vramUsedB: toInt(used) ?? 0, vramTotalB: toInt(total) ?? 0, tempC};
}
