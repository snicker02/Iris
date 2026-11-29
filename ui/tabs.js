// Iris — phone layout: docked view, pill tabs under it, one section open at a time (snicker02 app standard).
const MQ = '(max-width: 760px), (max-height: 500px) and (orientation: landscape)';

export function setupTabs(panel, key = 'iris.tab', onSwitch) {
  const mq = matchMedia(MQ);
  const bar = document.createElement('nav');
  bar.className = 'ptabs';
  bar.setAttribute('role', 'tablist');
  panel.prepend(bar);
  const secs = () => [...panel.querySelectorAll(':scope > .sec')];
  const visible = () => secs().filter(s => !s.hidden);
  let cur = null;
  try { cur = localStorage.getItem(key); } catch (e) { /* ignore */ }

  function build() {
    bar.textContent = '';
    visible().forEach(s => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'tab');
      b.dataset.tab = s.dataset.tab;
      b.textContent = (s.querySelector(':scope > h2') || {}).textContent || s.dataset.tab;
      b.addEventListener('click', () => show(s.dataset.tab));
      bar.appendChild(b);
    });
    show(cur);
  }
  function show(id) {
    const v = visible();
    if (!v.length) return;
    const target = v.find(s => s.dataset.tab === id) || v[0];
    cur = target.dataset.tab;
    secs().forEach(s => s.classList.toggle('tabon', s === target));
    bar.querySelectorAll('button').forEach(b => { const on = b.dataset.tab === cur; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    try { localStorage.setItem(key, cur); } catch (e) { /* ignore */ }
    if (onSwitch) onSwitch(cur);
  }
  function apply() {
    document.body.classList.toggle('tabbed', mq.matches);
    if (mq.matches) build();
    else secs().forEach(s => s.classList.remove('tabon'));
    window.dispatchEvent(new Event('resize'));
  }
  mq.addEventListener ? mq.addEventListener('change', apply) : mq.addListener(apply);
  new MutationObserver(recs => { if (mq.matches && recs.some(r => r.target.parentElement === panel && r.target.classList.contains('sec'))) build(); }).observe(panel, { attributes: true, subtree: true, attributeFilter: ['hidden'] });
  apply();
  return { show, get current() { return cur; }, get tabbed() { return mq.matches; } };
}
