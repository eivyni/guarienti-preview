const fs = require("fs");
const path = require("path");

const rootDir = path.resolve(__dirname, "..");
const midiaDir = path.join(rootDir, "midia");
const manifestOut = path.join(midiaDir, "manifest.json");

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);

function getPngDimensions(buf) {
    if (buf.length < 24) return null;
    if (buf.toString("ascii", 1, 4) !== "PNG") return null;
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function getGifDimensions(buf) {
    if (buf.length < 10) return null;
    const sig = buf.toString("ascii", 0, 3);
    if (sig !== "GIF") return null;
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
}

function getJpegDimensions(buf) {
    if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
    let offset = 2;
    while (offset + 4 < buf.length) {
        if (buf[offset] !== 0xff) {
            offset += 1;
            continue;
        }
        const marker = buf[offset + 1];
        if (marker === 0xd8 || marker === 0xd9) {
            offset += 2;
            continue;
        }
        const len = buf.readUInt16BE(offset + 2);
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            if (offset + 9 < buf.length) {
                return {
                    height: buf.readUInt16BE(offset + 5),
                    width: buf.readUInt16BE(offset + 7)
                };
            }
        }
        if (len < 2) break;
        offset += 2 + len;
    }
    return null;
}

function getWebpDimensions(buf) {
    if (buf.length < 30) return null;
    if (buf.toString("ascii", 0, 4) !== "RIFF" || buf.toString("ascii", 8, 12) !== "WEBP") return null;
    const chunk = buf.toString("ascii", 12, 16);
    if (chunk === "VP8 " && buf.length >= 30) {
        return {
            width: buf.readUInt16LE(26) & 0x3fff,
            height: buf.readUInt16LE(28) & 0x3fff
        };
    }
    if (chunk === "VP8L" && buf.length >= 25) {
        const b1 = buf[21];
        const b2 = buf[22];
        const b3 = buf[23];
        const b4 = buf[24];
        return {
            width: 1 + (((b2 & 0x3f) << 8) | b1),
            height: 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6))
        };
    }
    if (chunk === "VP8X" && buf.length >= 30) {
        return {
            width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
            height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
        };
    }
    return null;
}

function getSvgDimensions(buf) {
    const text = buf.toString("utf8", 0, Math.min(buf.length, 4096));
    const widthMatch = text.match(/\bwidth=["'](\d+(?:\.\d+)?)(?:px)?["']/i);
    const heightMatch = text.match(/\bheight=["'](\d+(?:\.\d+)?)(?:px)?["']/i);
    if (widthMatch && heightMatch) {
        return {
            width: Math.round(Number(widthMatch[1])),
            height: Math.round(Number(heightMatch[1]))
        };
    }
    const viewBoxMatch = text.match(/\bviewBox=["'][\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)["']/i);
    if (viewBoxMatch) {
        return {
            width: Math.round(Number(viewBoxMatch[1])),
            height: Math.round(Number(viewBoxMatch[2]))
        };
    }
    return null;
}

function getImageDimensions(filePath, ext) {
    const buf = fs.readFileSync(filePath);
    if (ext === ".png") return getPngDimensions(buf);
    if (ext === ".gif") return getGifDimensions(buf);
    if (ext === ".jpg" || ext === ".jpeg") return getJpegDimensions(buf);
    if (ext === ".webp") return getWebpDimensions(buf);
    if (ext === ".svg") return getSvgDimensions(buf);
    return null;
}

function walkDir(dir, baseDir) {
    let entries = [];
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
        if (item.name.startsWith(".")) continue;
        const fullPath = path.join(dir, item.name);
        if (item.isDirectory()) {
            entries = entries.concat(walkDir(fullPath, baseDir));
        } else if (item.isFile()) {
            const ext = path.extname(item.name).toLowerCase();
            if (!IMAGE_EXTENSIONS.has(ext)) continue;
            const relPath = path.relative(baseDir, fullPath).split(path.sep).join("/");
            const parts = relPath.split("/");
            const category = parts.length > 1 ? parts[0] : "geral";
            const stats = fs.statSync(fullPath);
            const dims = getImageDimensions(fullPath, ext);
            entries.push({
                name: item.name,
                path: relPath,
                url: `/midia/${relPath}`,
                category,
                ext: ext.slice(1).toUpperCase(),
                bytes: stats.size,
                width: dims ? dims.width : null,
                height: dims ? dims.height : null
            });
        }
    }
    return entries;
}

function updateMidia() {
    if (!fs.existsSync(midiaDir)) {
        fs.mkdirSync(midiaDir, { recursive: true });
    }
    const items = walkDir(midiaDir, midiaDir).sort((a, b) => a.path.localeCompare(b.path));
    const manifest = {
        baseUrl: "https://frigorificoguarienti.com.br",
        generatedAt: new Date().toISOString(),
        total: items.length,
        items
    };
    fs.writeFileSync(manifestOut, JSON.stringify(manifest, null, 2) + "\n", "utf8");
    console.log(`midia/manifest.json atualizado (${items.length} imagens).`);
}

updateMidia();
