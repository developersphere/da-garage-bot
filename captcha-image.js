const fs = require("node:fs");
const path = require("node:path");
const { PNG } = require("pngjs");

const FONT = {
 A:["01110","10001","10001","11111","10001","10001","10001"],
 B:["11110","10001","10001","11110","10001","10001","11110"],
 C:["01111","10000","10000","10000","10000","10000","01111"],
 D:["11110","10001","10001","10001","10001","10001","11110"],
 E:["11111","10000","10000","11110","10000","10000","11111"],
 F:["11111","10000","10000","11110","10000","10000","10000"],
 G:["01111","10000","10000","10111","10001","10001","01111"],
 H:["10001","10001","10001","11111","10001","10001","10001"],
 J:["00111","00010","00010","00010","10010","10010","01100"],
 K:["10001","10010","10100","11000","10100","10010","10001"],
 L:["10000","10000","10000","10000","10000","10000","11111"],
 M:["10001","11011","10101","10101","10001","10001","10001"],
 N:["10001","11001","10101","10011","10001","10001","10001"],
 P:["11110","10001","10001","11110","10000","10000","10000"],
 Q:["01110","10001","10001","10001","10101","10010","01101"],
 R:["11110","10001","10001","11110","10100","10010","10001"],
 S:["01111","10000","10000","01110","00001","00001","11110"],
 T:["11111","00100","00100","00100","00100","00100","00100"],
 U:["10001","10001","10001","10001","10001","10001","01110"],
 V:["10001","10001","10001","10001","10001","01010","00100"],
 W:["10001","10001","10001","10101","10101","10101","01010"],
 X:["10001","10001","01010","00100","01010","10001","10001"],
 Y:["10001","10001","01010","00100","00100","00100","00100"],
 Z:["11111","00001","00010","00100","01000","10000","11111"],
 2:["01110","10001","00001","00010","00100","01000","11111"],
 3:["11110","00001","00001","01110","00001","00001","11110"],
 4:["00010","00110","01010","10010","11111","00010","00010"],
 5:["11111","10000","10000","11110","00001","00001","11110"],
 6:["01110","10000","10000","11110","10001","10001","01110"],
 7:["11111","00001","00010","00100","01000","01000","01000"],
 8:["01110","10001","10001","01110","10001","10001","01110"],
 9:["01110","10001","10001","01111","00001","00001","01110"]
};

function pixel(png, x, y, color, alpha = 255) {
    x = Math.round(x);
    y = Math.round(y);

    if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;

    const i = (png.width * y + x) * 4;
    const a = alpha / 255;
    const old = 1 - a;

    png.data[i] = color[0] * a + png.data[i] * old;
    png.data[i + 1] = color[1] * a + png.data[i + 1] * old;
    png.data[i + 2] = color[2] * a + png.data[i + 2] * old;
    png.data[i + 3] = 255;
}

function drawCharacter(png, char, x, y, scale, angle) {
    const glyph = FONT[char];
    if (!glyph) return;

    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const width = 5 * scale;
    const height = 7 * scale;

    function drawPass(color, offset) {
        for (let row = 0; row < 7; row++) {
            for (let col = 0; col < 5; col++) {
                if (glyph[row][col] !== "1") continue;

                for (let py = 0; py < scale; py += 2) {
                    for (let px = 0; px < scale; px += 2) {
                        const dx = col * scale + px - width / 2;
                        const dy = row * scale + py - height / 2;

                        const rx = x + dx * cos - dy * sin + offset;
                        const ry = y + dx * sin + dy * cos + offset;

                        pixel(png, rx, ry, color);
                    }
                }
            }
        }
    }

    drawPass([20, 12, 5], 5);
    drawPass([255, 235, 190], 0);
}

async function createCaptchaImage(code) {
    const backgroundPath = path.join(
        __dirname,
        "assets",
        "captcha-background.png"
    );

    const png = PNG.sync.read(fs.readFileSync(backgroundPath));

    const scale = Math.min(24, Math.floor(png.height * 0.30 / 7));
    const gap = Math.floor(scale * 0.8);
    const charWidth = scale * 5;
    const totalWidth = code.length * charWidth + (code.length - 1) * gap;

    const startX = (png.width - totalWidth) / 2 + charWidth / 2;
    const centerY = png.height / 2;

    for (let i = 0; i < code.length; i++) {
        const x = startX + i * (charWidth + gap);
        const angle = (Math.random() - 0.5) * 0.16;

        drawCharacter(png, code[i], x, centerY, scale, angle);
    }

    return PNG.sync.write(png);
}

module.exports = { createCaptchaImage };
