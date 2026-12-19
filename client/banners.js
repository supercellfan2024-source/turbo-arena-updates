// Banner looks (CSS only). Which ones you may use is decided by the server (free "plain" or bought items).
export const BANNER_CSS = {
  plain: 'linear-gradient(120deg,#16213f,#1d2e5c)',
  sunrise: 'linear-gradient(110deg,#ff5f6d 0%,#ffb347 55%,#ffe29a 100%)',
  grid: 'repeating-linear-gradient(0deg,rgba(34,232,255,.35) 0 1px,transparent 1px 14px),repeating-linear-gradient(90deg,rgba(34,232,255,.35) 0 1px,transparent 1px 14px),linear-gradient(120deg,#12002e,#3a0a7a)',
  carbon: 'repeating-linear-gradient(45deg,#1b1d22 0 6px,#2a2d34 6px 12px)',
  royal: 'linear-gradient(115deg,#3b1d00,#d4af37 45%,#fff0a6 52%,#d4af37 60%,#3b1d00)',
  cosmos: 'radial-gradient(circle at 20% 30%,#ff7bd5 0,transparent 35%),radial-gradient(circle at 80% 70%,#35b6ff 0,transparent 40%),linear-gradient(120deg,#05011a,#2a0b5e)',
};
export const bannerStyle = id => `background:${BANNER_CSS[id] || BANNER_CSS.plain}`;
