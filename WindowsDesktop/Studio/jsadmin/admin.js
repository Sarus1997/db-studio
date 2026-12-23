import { applyPrefs, loadSharedPrefs, S } from './core/state.js';
import { initNavigation, route } from './router.js';
import { renderTopbar } from './components/topbar.js';
import { openCommandPalette } from './components/command-palette.js';

applyPrefs();
if(window===top)await import('./desktop.js');
else {
 window.pane=parent.attachPane(window);
 await import('./pane.js');
}
window.addEventListener('storage',applyPrefs);
window.addEventListener('hashchange',()=>{if(S.auth.authenticated && S.mysql)route()});
window.addEventListener('keydown',e=>{
 if(S.mysql && e.ctrlKey && e.key.toLowerCase()==='k'){e.preventDefault();openCommandPalette()}
});
