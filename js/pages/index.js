// Page script for index.html: three sample pages, each marked in red pen and then turned like a page in a book.
// Loops for as long as the page is open. Clicking a mark stops it there.
(function(){
  const pile = document.querySelector(".pile"), pages = [...pile.querySelectorAll(".page")];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window) || !pile.getAnimations;
  const READ_MS = 2600, TURN_MS = 950, STRIPS = 10;
  let at = 0, auto = !calm, turning = false, run = 0;

  const sleep = ms => new Promise(ok=>setTimeout(ok, ms));
  // Runs `fn` the first time `el` is properly on screen.
  function onSight(el, fn){
    new IntersectionObserver((seen, o)=>{ if(seen.some(e=>e.isIntersecting)){ o.disconnect(); fn(); } }, { threshold: .5 }).observe(el);
  }

  // ---- reading the marks ----
  function read(page, slip){
    page.querySelectorAll(".slip").forEach(s=>s.setAttribute("aria-pressed", s === slip));
    page.querySelector(".page-note .dot").textContent = slip.querySelector(".dot").textContent;
    page.querySelector(".page-note p").textContent = slip.dataset.note;
  }
  pages.forEach(page=>page.querySelectorAll(".slip").forEach(slip=>{ slip.onclick = ()=>{ if(turning) return; takeOver(); settle(page); page.querySelector(".page-note").setAttribute("aria-live", "polite"); read(page, slip); }; }));
  const settle = page => page.classList.remove("waiting", "marking");   // every mark in place

  function takeOver(){ auto = false; run++; }

  // ---- marking, then turning ----
  function mark(page){
    read(page, page.querySelector(".slip"));
    page.classList.remove("waiting", "marking"); void page.offsetWidth; page.classList.add("marking");
  }
  // Waits for the pen to finish, gives time to read, then turns. Stops if someone takes over.
  async function playOn(){
    const mine = ++run;
    await Promise.allSettled(pages[at].getAnimations({ subtree: true }).map(a=>a.finished));
    await sleep(READ_MS);
    if(mine !== run || !auto) return;
    await turnTo((at + 1) % pages.length);
    if(auto) playOn();
  }

  async function turnTo(to){
    turning = true;
    pages[to].classList.add("waiting");
    const flip = makeFlip(pages[at]);   // the old page lifts off the new one
    at = to;
    show();
    pile.append(flip.el);
    await flip.play();
    flip.el.remove();
    turning = false;
    mark(pages[to]);
  }
  function show(){
    pages.forEach((p, i)=>p.classList.toggle("current", i === at));
    pile.dataset.left = pages.length - 1 - at;
  }

  // A copy of the page cut into upright strips, each hinged to the one before it. Turning every hinge a little
  // bends the sheet: the right edge lifts first, the rest follows, and the edge trails behind at the end.
  function makeFlip(page){
    const el = document.createElement("div"), w = page.offsetWidth, step = Math.ceil(w / STRIPS), strips = [], shades = [];
    el.className = "flip"; el.setAttribute("aria-hidden", "true"); el.inert = true;
    let parent = el;
    for(let i = 0, x = 0; x < w; i++, x += step){
      const strip = document.createElement("div"); strip.className = "strip";
      strip.style.left = (i ? step : 0) + "px"; strip.style.width = Math.min(step, w - x) + "px";
      const front = document.createElement("div"), reverse = document.createElement("div");
      front.className = "face"; reverse.className = "face back";
      const copy = page.cloneNode(true);
      copy.classList.remove("marking", "waiting"); copy.style.left = -x + "px"; copy.style.width = w + "px";
      front.append(copy);
      [front, reverse].forEach(f=>{ const s = document.createElement("div"); s.className = "shade"; f.append(s); shades.push(s); });
      strip.append(front, reverse); parent.append(strip);
      strips.push(strip); parent = strip;
    }
    return { el, play(){
      const bend = strips.length - 1, turn = deg => ({ transform: `rotateY(${deg}deg)` });
      const opts = { duration: TURN_MS, easing: "cubic-bezier(.45,.05,.55,.95)", fill: "both" };
      const hinge = [0, -14, -52, -92, -112], curl = [0, -62, -58, -6, 26], offset = [0, .28, .52, .78, 1];
      const all = strips.map((s, i)=>s.animate(offset.map((o, k)=>({ ...turn(i ? curl[k] / bend : hinge[k]), offset: o })), opts));
      shades.forEach(s=>all.push(s.animate([{ opacity: 0 }, { opacity: .05, offset: .28 }, { opacity: .16, offset: .6 }, { opacity: .1 }], opts)));
      all.push(el.animate([{ opacity: 1 }, { opacity: 1, offset: .56 }, { opacity: 0, offset: .86 }, { opacity: 0 }], opts));   // gone before it covers the headline
      return Promise.allSettled(all.map(a=>a.finished));
    } };
  }

  if(calm) return;
  pages.forEach(p=>p.classList.add("waiting"));
  onSight(pile, ()=>{ if(!auto) return; mark(pages[0]); playOn(); });
  document.querySelectorAll(".steps li").forEach(li=>{ li.classList.add("unread"); onSight(li, ()=>li.classList.replace("unread", "reached")); });
})();
