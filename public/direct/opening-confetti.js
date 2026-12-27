export function createOpeningConfetti(canvas) {
  const context = canvas.getContext("2d");
  const colors = ["#f46f7d", "#f2b84b", "#b69cf2", "#6fd3b5", "#6cb8f0", "#ff9fb8"];
  let particles = [];
  let frame = 0;
  let last = 0;
  let width = 0;
  let height = 0;
  let drizzling = false;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = innerWidth;
    height = innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  function spawn(x, y, vx, vy) {
    particles.push({ x, y, vx, vy, size: 6 + Math.random() * 6, round: Math.random() < .3,
      rotation: Math.random() * Math.PI, spin: (Math.random() - .5) * .3, tilt: Math.random() * Math.PI,
      tiltSpeed: .05 + Math.random() * .08, sway: Math.random() * Math.PI * 2,
      color: colors[Math.floor(Math.random() * colors.length)] });
  }
  function step(time) {
    const delta = last ? Math.min(3, (time - last) / 16.67) : 1;
    last = time;
    context.clearRect(0, 0, width, height);
    if (drizzling && Math.random() < .22 * delta) spawn(Math.random() * width, -14, (Math.random() - .5) * 1.2, 1 + Math.random() * 1.4);
    particles = particles.filter((p) => p.y < height + 30 && p.x > -60 && p.x < width + 60);
    for (const p of particles) {
      p.vx *= Math.pow(.985, delta);
      p.vy = Math.min(p.vy * Math.pow(.985, delta) + .14 * delta, 3.4);
      p.sway += .05 * delta;
      p.x += (p.vx + Math.sin(p.sway) * .6) * delta;
      p.y += p.vy * delta;
      p.rotation += p.spin * delta;
      p.tilt += p.tiltSpeed * delta;
      context.save();
      context.translate(p.x, p.y);
      context.rotate(p.rotation);
      context.scale(1, Math.cos(p.tilt));
      context.fillStyle = p.color;
      if (p.round) {
        context.beginPath();
        context.arc(0, 0, p.size / 2.6, 0, Math.PI * 2);
        context.fill();
      } else {
        context.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      }
      context.restore();
    }
    if (particles.length || drizzling) frame = requestAnimationFrame(step);
    else { frame = 0; last = 0; }
  }
  function run() { if (!frame) frame = requestAnimationFrame(step); }
  function cannon(x, angle) {
    for (let i = 0; i < 70; i++) {
      const direction = angle + (Math.random() - .5) * .7;
      const power = 9 + Math.random() * 11;
      spawn(x, height * .72, Math.cos(direction) * power, Math.sin(direction) * power);
    }
    run();
  }
  resize();
  return {
    resize,
    celebrate() { cannon(0, -Math.PI / 3); cannon(width, -Math.PI * 2 / 3); },
    drizzle(on) { drizzling = on; if (on) run(); },
    stop() {
      drizzling = false;
      particles = [];
      cancelAnimationFrame(frame);
      frame = 0;
      context.clearRect(0, 0, width, height);
    }
  };
}
