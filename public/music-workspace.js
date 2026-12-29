(() => {
  'use strict';
  function syncNavigation() {
    const collection=location.pathname==='/audio.html'&&location.hash==='#collection';
    document.querySelectorAll('.music-navigation a').forEach(link=>{
      const href=link.getAttribute('href'),selected=href==='/audio.html#collection'?collection:href===location.pathname&&!collection;
      if(selected)link.setAttribute('aria-current',href.includes('#')?'location':'page');else link.removeAttribute('aria-current');
    });
  }
  const tabs=[...document.querySelectorAll('[data-music-tab]')];
  function selectTab(tab,focus=false) {
    for(const item of tabs){const selected=item===tab;item.setAttribute('aria-selected',String(selected));item.tabIndex=selected?0:-1;document.getElementById(item.getAttribute('aria-controls')).hidden=!selected;}
    if(focus)tab.focus();
  }
  for(const tab of tabs){
    tab.addEventListener('click',()=>{selectTab(tab);history.replaceState(null,'','#'+tab.dataset.musicTab);});
    tab.addEventListener('keydown',event=>{
      const visibleTabs=tabs.filter(item=>!item.hidden),index=visibleTabs.indexOf(tab);
      let next;if(event.key==='ArrowRight')next=(index+1)%visibleTabs.length;if(event.key==='ArrowLeft')next=(index+visibleTabs.length-1)%visibleTabs.length;if(event.key==='Home')next=0;if(event.key==='End')next=visibleTabs.length-1;
      if(next!==undefined&&visibleTabs[next]){event.preventDefault();visibleTabs[next].click();visibleTabs[next].focus();}
    });
  }
  function fromHash(){const tab=tabs.find(item=>'#'+item.dataset.musicTab===location.hash);if(tab)selectTab(tab);syncNavigation();}
  if(tabs.length)selectTab(tabs.find(item=>'#'+item.dataset.musicTab===location.hash)||tabs[0]);
  window.addEventListener('hashchange',fromHash);syncNavigation();
})();
