function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.roundRect(x, y, width, height, radius);
}

function flower(context, x, y, radius, rotation) {
  context.save();
  context.translate(x, y);
  context.rotate(rotation);
  for (let index = 0; index < 5; index++) {
    context.rotate(Math.PI * 2 / 5);
    context.beginPath();
    context.ellipse(0, -radius * 0.63, radius * 0.38, radius * 0.68, 0, 0, Math.PI * 2);
    context.fill();
  }
  context.fillStyle = "#c99877";
  context.beginPath();
  context.arc(0, 0, radius * 0.16, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function linesFor(context, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of text.trim().split(/\s+/u)) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const character of Array.from(word)) {
      if (line && context.measureText(line + character).width > maxWidth) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawWish(context, wish) {
  let lines;
  for (let size = 94; size >= 48; size -= 2) {
    context.font = `500 ${size}px "Cormorant Garamond", Georgia, serif`;
    lines = linesFor(context, wish, 1170);
    if (lines.length <= 3) {
      const lineHeight = size * 1.12;
      lines.forEach((line, index) => context.fillText(line, 800, 616 + (index - (lines.length - 1) / 2) * lineHeight));
      return;
    }
  }
  const visible = lines.slice(0, 3);
  while (context.measureText(`${visible[2]}…`).width > 1170) visible[2] = Array.from(visible[2]).slice(0, -1).join("");
  visible[2] += "…";
  visible.forEach((line, index) => context.fillText(line, 800, 616 + (index - 1) * 54));
}

function qrFor(url, qrCode) {
  try {
    return qrCode.create(url, { errorCorrectionLevel: "M" });
  } catch (error) {
    try {
      return qrCode.create(url, { errorCorrectionLevel: "L" });
    } catch (fallbackError) {
      console.error("Could not encode the gift link as a QR code:", error, fallbackError);
      throw new Error("This gift is too long to fit in a scannable card. Please share its link instead.");
    }
  }
}

export async function makeGiftCard(url, gift, qrCode) {
  const qr = qrFor(url, qrCode);
  await Promise.all([
    document.fonts.load('500 94px "Cormorant Garamond"', gift.wish),
    document.fonts.load('600 38px "DM Sans"')
  ]);
  const canvas = document.createElement("canvas");
  canvas.width = 1600;
  canvas.height = 2500;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not create the gift image.");

  const christmas = gift.template === "christmas";
  const background = context.createLinearGradient(0, 0, 1600, 2500);
  background.addColorStop(0, christmas ? "#11293b" : "#452333");
  background.addColorStop(0.55, christmas ? "#295244" : "#713c4c");
  background.addColorStop(1, christmas ? "#0b1c2a" : "#38202e");
  context.fillStyle = background;
  context.fillRect(0, 0, 1600, 2500);
  context.strokeStyle = "rgba(235, 201, 168, .55)";
  context.lineWidth = 2;
  roundRect(context, 56, 56, 1488, 2388, 42);
  context.stroke();

  context.fillStyle = christmas ? "#fff9eb" : "#fff9f3";
  roundRect(context, 100, 100, 1400, 2300, 20);
  context.fill();
  context.strokeStyle = "#e9cfc5";
  context.lineWidth = 2;
  roundRect(context, 126, 126, 1348, 2248, 10);
  context.stroke();

  if (christmas) {
    context.fillStyle = "#bea36e";
    context.font = "72px Georgia, serif";
    for (const [x, y] of [[190, 200], [1400, 240], [230, 2245], [1375, 2280]]) {
      context.fillText("✦", x, y);
    }
  } else {
    context.fillStyle = "#efd5d2";
    flower(context, 172, 190, 74, 0.3);
    flower(context, 1410, 236, 81, -0.3);
    flower(context, 220, 2245, 65, 0.1);
    flower(context, 1380, 2285, 66, 0.4);
    context.fillStyle = "#f4e3df";
    flower(context, 248, 150, 43, 0.2);
    flower(context, 1350, 160, 46, 0.3);
  }

  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = christmas ? "#58745b" : "#a26a73";
  context.font = '600 36px "DM Sans", sans-serif';
  context.fillText(christmas ? "A LITTLE CHRISTMAS MAGIC, JUST FOR YOU" : "A LITTLE SOMETHING, MADE JUST FOR YOU", 800, 278);

  context.strokeStyle = "#d7aeb0";
  context.lineWidth = 4;
  roundRect(context, 690, 352, 220, 150, 12);
  context.stroke();
  context.beginPath();
  context.moveTo(692, 363);
  context.lineTo(800, 439);
  context.lineTo(908, 363);
  context.moveTo(692, 494);
  context.lineTo(765, 430);
  context.moveTo(908, 494);
  context.lineTo(835, 430);
  context.stroke();
  context.fillStyle = "#ab6572";
  context.beginPath();
  context.arc(800, 439, 25, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#fff9f3";
  context.font = '26px Georgia, serif';
  context.fillText("♥", 800, 441);

  context.fillStyle = christmas ? "#234c3d" : "#653747";
  drawWish(context, gift.wish || "A little surprise for you");
  context.strokeStyle = "#e8d0ca";
  context.lineWidth = 2;
  context.beginPath();
  context.moveTo(470, 792);
  context.lineTo(1130, 792);
  context.stroke();
  context.fillStyle = "#8b5a65";
  context.font = '500 46px "DM Sans", sans-serif';
  context.fillText("There’s more waiting inside.", 800, 867);
  context.font = '500 34px "DM Sans", sans-serif';
  context.fillStyle = "#9d777b";
  context.fillText("SCAN TO OPEN YOUR SURPRISE", 800, 931);

  const quiet = 4;
  const maxSize = qr.modules.size <= 105 ? 1000 : 1400;
  const moduleSize = Math.floor(maxSize / (qr.modules.size + quiet * 2));
  const qrSize = moduleSize * (qr.modules.size + quiet * 2);
  const left = Math.round((1600 - qrSize) / 2);
  const top = 1000 + Math.floor((1300 - qrSize) / 2);
  context.fillStyle = "#ffffff";
  context.fillRect(left, top, qrSize, qrSize);
  context.fillStyle = "#24141a";
  for (let row = 0; row < qr.modules.size; row++) {
    for (let column = 0; column < qr.modules.size; column++) {
      if (qr.modules.get(row, column)) {
        context.fillRect(left + (column + quiet) * moduleSize, top + (row + quiet) * moduleSize, moduleSize, moduleSize);
      }
    }
  }
  context.fillStyle = "#aa7a7c";
  context.font = '500 31px "DM Sans", sans-serif';
  context.fillText("MADE WITH LOVE  ·  SCANORA", 800, 2350);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This browser could not save the gift image.");
  return { canvas, blob };
}
