(() => {
  'use strict';
  document.addEventListener('DOMContentLoaded', () => {
    const nav=document.querySelector('.photo-studio .section-nav');
    if(!nav)return;
    const collections=document.querySelector('.library-collections'),albums=document.getElementById('libraryAlbums');
    if(collections&&albums){
      const overview=document.createElement('div');overview.className='workspace-library-overview';collections.before(overview);overview.append(collections,albums);
    }
    const text=(en,vi)=>document.documentElement.lang==='vi'?vi:en;
    const trigger=document.createElement('button');trigger.type='button';trigger.className='workspace-search';
    trigger.innerHTML='<span></span><kbd></kbd>';nav.querySelector('.site-brand').after(trigger);
    const dialog=document.createElement('dialog');dialog.className='workspace-command';dialog.setAttribute('aria-labelledby','workspaceCommandTitle');
    dialog.innerHTML='<header><h2 id="workspaceCommandTitle"></h2><button type="button">×</button></header><input type="search" autocomplete="off"><div class="workspace-command-results"></div><footer></footer>';
    document.body.append(dialog);
    const input=dialog.querySelector('input'),results=dialog.querySelector('.workspace-command-results');
    let returnFocus=null;
    function commands(){
      const items=[...nav.querySelectorAll('a:not(.site-brand):not([hidden])')].map(link=>({name:link.textContent.trim(),detail:text('Open page','Mở trang'),run:()=>{location.href=link.href;}}));
      if(!document.body.classList.contains('page-login')){
        for(const [tool,en,vi] of [['enhance','Enhance photo','Nâng cấp ảnh'],['restore','Restore photo','Khôi phục ảnh'],['batch','Batch restore','Khôi phục hàng loạt'],['scan','Prepare a scan','Chuẩn bị ảnh quét']])items.push({name:text(en,vi),detail:text('Photo tool','Công cụ ảnh'),run:()=>{location.href=`/photo-tools.html?tool=${tool}`;}});
        const field=document.getElementById('photoLibrarySearch')||document.getElementById('generationPrompt')||document.getElementById('videoPrompt');
        if(field)items.unshift({name:text(field.type==='search'?'Search this library':'Write a prompt',field.type==='search'?'Tìm trong thư viện':'Viết mô tả'),detail:text('On this page','Trên trang này'),run:()=>{field.scrollIntoView({block:'center'});field.focus();}});
      }
      return items;
    }
    function render(){
      results.replaceChildren();
      const query=input.value.trim().toLocaleLowerCase();
      for(const item of commands().filter(item=>`${item.name} ${item.detail}`.toLocaleLowerCase().includes(query))){
        const button=document.createElement('button');button.type='button';
        const name=document.createElement('span'),detail=document.createElement('small');name.textContent=item.name;detail.textContent=item.detail;
        button.append(name,detail);button.onclick=()=>{dialog.close();item.run();};results.append(button);
      }
      if(!results.children.length){const empty=document.createElement('p');empty.textContent=text('No matching pages or tools.','Không tìm thấy trang hoặc công cụ phù hợp.');results.append(empty);}
    }
    function open(){
      if(document.querySelector('dialog[open],.modal[style*="display: flex"],.lv-overlay:not([hidden])'))return;
      returnFocus=document.activeElement;input.value='';render();dialog.showModal();input.focus();
    }
    trigger.onclick=open;input.addEventListener('input',render);
    dialog.querySelector('header button').onclick=()=>dialog.close();
    dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
    dialog.addEventListener('close',()=>{if(returnFocus?.isConnected)returnFocus.focus();});
    dialog.addEventListener('keydown',event=>{
      const buttons=[...results.querySelectorAll('button')],index=buttons.indexOf(document.activeElement);
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();const next=event.key==='ArrowDown'?(index+1)%buttons.length:(index<=0?buttons.length-1:index-1);buttons[next]?.focus();
      }else if(event.key==='Enter'&&event.target===input){event.preventDefault();buttons[0]?.click();}
    });
    document.addEventListener('keydown',event=>{
      if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'&&!event.altKey){event.preventDefault();if(dialog.open)dialog.close();else open();}
    });
    const top=document.createElement('button');top.type='button';top.className='workspace-back-top';top.textContent='↑';top.hidden=true;document.body.append(top);
    const updateTop=()=>{top.hidden=window.scrollY<650;};window.addEventListener('scroll',updateTop,{passive:true});updateTop();
    top.onclick=()=>{window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});document.querySelector('.hero h1')?.focus({preventScroll:true});};
    const heading=document.querySelector('.hero h1');if(heading)heading.tabIndex=-1;
    function translate(){
      trigger.querySelector('span').textContent=text('⌕  Jump to…','⌕  Đi tới…');trigger.querySelector('kbd').textContent=/Mac|iPhone|iPad/.test(navigator.platform)?'⌘ K':'Ctrl K';
      trigger.setAttribute('aria-label',text('Find a page or tool','Tìm trang hoặc công cụ'));trigger.setAttribute('aria-haspopup','dialog');
      dialog.querySelector('h2').textContent=text('Where would you like to go?','Bạn muốn đi đâu?');
      dialog.querySelector('header button').setAttribute('aria-label',text('Close navigation search','Đóng tìm kiếm điều hướng'));
      input.placeholder=text('Search pages and tools…','Tìm trang và công cụ…');input.setAttribute('aria-label',text('Search pages and tools','Tìm trang và công cụ'));
      dialog.querySelector('footer').textContent=text('↑ ↓ Navigate · Enter Open · Esc Close','↑ ↓ Di chuyển · Enter Mở · Esc Đóng');
      top.title=text('Back to top','Lên đầu trang');top.setAttribute('aria-label',top.title);if(dialog.open)render();
    }
    translate();new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  });
})();
