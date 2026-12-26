// Animations: scroll progress, scroll reveal, 3D tilt and floating 3D leaves.
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const add = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string) => {
  const el = document.createElement(tag); el.className = cls; el.setAttribute('aria-hidden', 'true'); document.body.append(el); return el;
};

const bar = add('div', 'fx-bar');
const progress = () => { bar.style.transform = `scaleX(${scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight)})`; };
addEventListener('scroll', progress, { passive: true }); progress();

if (!calm) {
  const seen = new IntersectionObserver((list) => list.filter((e) => e.isIntersecting).forEach((e, i) => {
    seen.unobserve(e.target);
    e.target.animate([{ opacity: 0, transform: 'perspective(900px) translateY(60px) rotateX(35deg)' }, { opacity: 1, transform: 'none' }],
      { duration: 700, delay: i * 90, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
  }), { threshold: 0.1 });
  document.querySelectorAll('.fact, .card, .acct, .box, main img, .rows > *, .steps > li, main p').forEach((el) => seen.observe(el));

  if (matchMedia('(hover: hover)').matches) {
    document.querySelectorAll<HTMLElement>('.card, .fact, .acct, .rows > *, .wallpics li').forEach((el) => {
      el.classList.add('fx-tilt');
      el.addEventListener('pointermove', (e) => {
        const r = el.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        el.style.transform = `perspective(800px) rotateX(${-y * 16}deg) rotateY(${x * 16}deg) scale(1.03)`;
      });
      el.addEventListener('pointerleave', () => { el.style.transform = ''; });
    });
  }

  const sky = add('canvas', 'fx-sky');
  const g = sky.getContext('2d')!;
  const size = () => { sky.width = innerWidth; sky.height = innerHeight; };
  addEventListener('resize', size); size();
  const leaves = Array.from({ length: innerWidth < 700 ? 12 : 26 }, () => ({ x: Math.random(), y: Math.random(), z: 0.4 + Math.random() * 0.9, p: Math.random() * 7 }));
  const draw = (ms: number) => {
    const t = ms / 1000;
    g.clearRect(0, 0, sky.width, sky.height);
    for (const l of leaves) {
      const y = ((((l.y - t * 0.018 * l.z) % 1) + 1) % 1) * (sky.height + 60) - 30;
      g.save();
      g.translate(l.x * sky.width + Math.sin(t * 0.6 + l.p) * 30 * l.z, y);
      g.rotate(Math.sin(t * 0.5 + l.p)); g.scale(l.z * Math.cos(t + l.p), l.z); // flip gives a 3D look
      g.fillStyle = l.p > 5 ? '#F5C330' : '#1F8A65';
      g.beginPath(); g.moveTo(0, -13); g.quadraticCurveTo(11, 0, 0, 13); g.quadraticCurveTo(-11, 0, 0, -13); g.fill();
      g.restore();
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
if (!calm) {
  // Headings arrive word by word (whole words, so Urdu letters stay joined).
  const words = new IntersectionObserver((list) => list.filter((e) => e.isIntersecting).forEach((e) => {
    words.unobserve(e.target);
    e.target.querySelectorAll('.fx-w').forEach((w, i) => w.animate(
      [{ opacity: 0, transform: 'translateY(.8em) rotateX(-90deg)', color: '#F5C330' }, { opacity: 1, transform: 'none' }],
      { duration: 800, delay: i * 130, easing: 'cubic-bezier(.2,1.4,.4,1)', fill: 'backwards' }));
  }));
  document.querySelectorAll('h1, h2, h3').forEach((h) => {
    if (h.children.length) return;
    h.replaceChildren(...(h.textContent ?? '').split(/(\s+)/).map((part) => {
      if (!part.trim()) return document.createTextNode(part);
      const s = document.createElement('span'); s.className = 'fx-w'; s.textContent = part; return s;
    }));
    words.observe(h);
  });

  const glow = add('div', 'fx-glow');
  addEventListener('pointermove', (e) => { glow.style.translate = `${e.clientX}px ${e.clientY}px`; });

  // 3D globe of trees' leaves behind the hero.
  const wall = document.querySelector('.wall');
  if (wall) {
    const c = document.createElement('canvas'); c.className = 'fx-globe'; c.setAttribute('aria-hidden', 'true'); wall.prepend(c);
    const g = c.getContext('2d')!;
    const N = 420;
    const dots = Array.from({ length: N }, (_, i) => { const y = 1 - (2 * i) / (N - 1), r = Math.sqrt(1 - y * y), a = i * 2.39996; return [Math.cos(a) * r, y, Math.sin(a) * r] as const; });
    const spin = (ms: number) => {
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      g.clearRect(0, 0, w, h);
      const R = Math.min(w, h) * 0.42, cx = document.dir === 'rtl' ? w * 0.27 : w * 0.73, cy = h * 0.42, t = ms / 4000;
      for (const [x, y, z] of dots) {
        const X = x * Math.cos(t) + z * Math.sin(t), Z = z * Math.cos(t) - x * Math.sin(t), k = 2.6 / (2.6 - Z);
        g.globalAlpha = 0.25 + (Z + 1) * 0.35; g.fillStyle = y > 0.6 ? '#D99A00' : '#0E7A58';
        g.beginPath(); g.ellipse(cx + X * R * k, cy + y * R * k, 5 * k * (Z + 1.3) / 2, 2.5 * k, t + y * 3, 0, 7); g.fill();
      }
      g.globalAlpha = 1; g.strokeStyle = '#F5C330'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(cx, cy, R * 1.45, R * 0.4, Math.sin(t) * 0.4, 0, 7); g.stroke();
      requestAnimationFrame(spin);
    };
    requestAnimationFrame(spin);
  }
}
export {};
