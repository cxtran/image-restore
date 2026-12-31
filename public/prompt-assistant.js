(() => {
  'use strict';
  if(window.PhotokiaPromptAssistant)return;
  const mounted=new WeakMap(),states=new Set();let sequence=0,scheduled=false;
  const text=(en,vi)=>document.documentElement.lang==='vi'?vi:en;
  const configById={
    generationPrompt:{context:'image',native:true},generationNegativePrompt:{context:'image',negative:true,native:true},
    karaokeSceneDirection:{context:'storyboard',native:true},
    videoPrompt:{context:'video'},videoNegative:{context:'video',negative:true},
    audioPrompt:{context:'music'},remixBrief:{context:'music'},
    restoreAiPrompt:{context:'restoration'},restoreAiNegativePrompt:{context:'restoration',negative:true},restoreRegionPrompt:{context:'restoration'},restoreProfileAppearance:{context:'facts'},
    mvDirection:{context:'storyboard'},mvCharacterPrompt:{context:'character'}
  };
  const node=(tag,className,content)=>{const el=document.createElement(tag);if(className)el.className=className;if(content)el.textContent=content;return el;};
  function config(field){
    if(field.readOnly||field.closest('[data-prompt-assistant-ui]')||field.dataset.promptAssistant==='off')return null;
    if(field.dataset.promptContext)return {context:field.dataset.promptContext,negative:field.dataset.promptNegative==='true'};
    if(configById[field.id])return configById[field.id];
    if(field.matches('.bt-prompt,.bt-override-prompt,.rm-ai-prompt')||field.id==='bt-prompt')return {context:'restoration',negative:/negative/i.test(field.id)};
    if(field.matches('textarea')&&/prompt|instructions|direction/i.test(field.id+' '+field.name+' '+field.getAttribute('aria-label')+' '+field.placeholder)&&!/lyric|transcript|json/i.test(field.id+' '+field.name))return {context:'image',negative:/negative/i.test(field.id)};
    return null;
  }
  function currentConfig(field){
    const c=config(field);
    if(field.id==='audioPrompt')return {...c,context:['effect','ambience'].includes(document.querySelector('input[name="kind"]:checked')?.value)?'sound':'music'};
    return c;
  }
  function setDisabled(button,value){if(button.disabled!==value)button.disabled=value;}
  function setText(el,value){if(el.textContent!==value)el.textContent=value;}
  function sync(s){
    const blocked=s.field.disabled||s.field.readOnly||s.busy;
    setDisabled(s.improve,blocked);setDisabled(s.apply,blocked||s.suggestion===null);setDisabled(s.undo,blocked||s.previous===null);setDisabled(s.dismiss,s.busy);
    setText(s.improve,s.busy?text('Improving…','Đang cải thiện…'):text('Prompt assistant','Trợ lý câu lệnh'));
    setText(s.apply,text('Use suggestion','Dùng gợi ý'));setText(s.undo,text('Undo','Hoàn tác'));setText(s.dismiss,text('Dismiss','Đóng gợi ý'));
  }
  function invalidate(s){s.version++;s.controller?.abort();s.controller=null;s.suggestion=null;s.panel.hidden=true;s.apply.hidden=true;s.busy=false;s.root.removeAttribute('aria-busy');setText(s.status,'');s.status.hidden=true;sync(s);}
  function invalidateContext(s){invalidate(s);s.previous=null;s.applied=null;s.undo.hidden=true;sync(s);}
  function changeValue(s,value){
    s.field.value=value;s.applying=true;
    try{s.field.dispatchEvent(new Event('input',{bubbles:true}));s.field.dispatchEvent(new Event('change',{bubbles:true}));}finally{s.applying=false;}
    s.field.focus();
  }
  function attach(field){
    const c=config(field);if(!c||c.native||mounted.has(field))return;
    const root=node('div','prompt-assistant'),controls=node('div','prompt-assistant-controls'),improve=node('button'),undo=node('button'),status=node('p','prompt-assistant-status'),panel=node('div','prompt-assistant-suggestion'),preview=node('div','prompt-assistant-preview'),actions=node('div','prompt-assistant-controls'),apply=node('button'),dismiss=node('button');
    root.dataset.promptAssistantUi='';root.dataset.promptFor=field.id||'';root.setAttribute('role','group');
    const fieldLabel=field.labels?.[0]?.textContent.trim()||field.getAttribute('aria-label')||field.id||text('prompt','câu lệnh');
    root.setAttribute('aria-label',text('Prompt assistant for ','Trợ lý câu lệnh cho ')+fieldLabel.slice(0,160));
    for(const b of [improve,undo,apply,dismiss]){b.type='button';b.className='ghost';}
    improve.classList.add('prompt-assistant-improve');undo.classList.add('prompt-assistant-undo');apply.classList.add('prompt-assistant-apply');dismiss.classList.add('prompt-assistant-dismiss');
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.hidden=true;status.id='promptAssistantStatus-'+(++sequence);
    preview.setAttribute('role','textbox');preview.setAttribute('aria-readonly','true');preview.setAttribute('aria-label',text('Suggested prompt','Câu lệnh gợi ý'));preview.tabIndex=0;
    panel.hidden=true;undo.hidden=true;apply.hidden=true;controls.append(improve,undo);actions.append(apply,dismiss);panel.append(preview,actions);root.append(controls,status,panel);
    const label=field.closest('label');(label||field).after(root);
    const s={field,root,improve,undo,status,panel,preview,apply,dismiss,busy:false,version:0,suggestion:null,previous:null,applied:null,controller:null};mounted.set(field,s);states.add(s);
    const say=(message,error=false)=>{status.textContent=message;status.hidden=!message;status.classList.toggle('is-error',error);};
    field.addEventListener('input',()=>{if(!s.applying){invalidate(s);say('');}});
    improve.onclick=async()=>{
      if(s.busy||field.disabled||field.readOnly)return;
      const original=field.value,configuration=currentConfig(field),limit=Math.min(4000,field.maxLength>0?field.maxLength:2000);
      if(!original.trim()&&!configuration.negative){say(text('Describe your idea in the field first.','Hãy nhập ý tưởng vào ô trước.'),true);field.focus();return;}
      if(original.length>limit||limit<40){say(text('Keep the prompt within this field’s character limit.','Hãy giữ câu lệnh trong giới hạn ký tự của ô.'),true);return;}
      const version=++s.version,controller=new AbortController();s.controller=controller;s.busy=true;s.suggestion=null;panel.hidden=true;sync(s);root.setAttribute('aria-busy','true');say(text('Improving your prompt with the local AI model…','Đang cải thiện câu lệnh bằng mô hình AI cục bộ…'));
      const timeout=setTimeout(()=>controller.abort(),95000);
      try{
        const response=await fetch('/api/generations/rewrite-prompt',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:original,context:configuration.context,negative:configuration.negative===true,max_length:limit}),signal:controller.signal});
        const result=await response.json();if(!response.ok)throw new Error(result.message||text('Prompt assistance is unavailable.','Trợ lý câu lệnh chưa khả dụng.'));
        if(!field.isConnected||s.version!==version)return;
        if(field.value!==original){say(text('Your prompt changed while the assistant was working. Your latest edits were kept.','Câu lệnh đã thay đổi khi trợ lý đang xử lý. Các chỉnh sửa gần nhất đã được giữ lại.'));return;}
        if(typeof result.prompt!=='string'||!result.prompt.trim()||result.prompt.length>limit)throw new Error(text('The suggestion did not fit this field. Your text is unchanged.','Gợi ý không phù hợp với giới hạn của ô. Nội dung của bạn không thay đổi.'));
        s.suggestion=result.prompt;s.original=original;preview.textContent=result.prompt;panel.hidden=false;apply.hidden=false;
        say(text('Review the suggestion before applying it. Your text is unchanged.','Xem lại gợi ý trước khi áp dụng. Nội dung của bạn không thay đổi.'));
      }catch(error){if(s.version===version&&field.isConnected)say(error.name==='AbortError'?text('The assistant timed out. Your text is unchanged.','Trợ lý đã hết thời gian chờ. Nội dung của bạn không thay đổi.'):error.message,true);}
      finally{clearTimeout(timeout);if(s.version===version){s.busy=false;s.controller=null;root.removeAttribute('aria-busy');sync(s);}}
    };
    apply.onclick=()=>{
      if(s.busy||s.suggestion===null||field.disabled||field.readOnly)return;
      if(field.maxLength>0&&s.suggestion.length>field.maxLength){invalidate(s);say(text('The suggestion no longer fits this field. Request a new suggestion.','Gợi ý không còn phù hợp với giới hạn của ô. Hãy yêu cầu gợi ý mới.'),true);return;}
      if(field.value!==s.original){invalidate(s);say(text('Your prompt changed. Request a new suggestion to keep your latest edits.','Câu lệnh đã thay đổi. Hãy yêu cầu gợi ý mới để giữ các chỉnh sửa gần nhất.'),true);return;}
      s.previous=field.value;s.applied=s.suggestion;const value=s.suggestion;invalidate(s);changeValue(s,value);undo.hidden=false;sync(s);say(text('Suggestion applied. You can edit it or undo.','Đã áp dụng gợi ý. Bạn có thể chỉnh sửa hoặc hoàn tác.'));
    };
    undo.onclick=()=>{
      if(s.previous===null||field.disabled||field.readOnly||s.busy)return;
      if(field.value!==s.applied){say(text('Your prompt has newer edits. Undo will not replace them.','Câu lệnh có chỉnh sửa mới. Hoàn tác sẽ không ghi đè nội dung đó.'),true);return;}
      const value=s.previous;invalidate(s);s.previous=null;s.applied=null;undo.hidden=true;changeValue(s,value);sync(s);say(text('Previous prompt restored.','Đã khôi phục câu lệnh trước.'));
    };
    dismiss.onclick=()=>{invalidate(s);say('');};sync(s);
  }
  function scan(){
    scheduled=false;
    for(const s of states){if(!s.field.isConnected){s.controller?.abort();s.root.remove();states.delete(s);mounted.delete(s.field);}else sync(s);}
    document.querySelectorAll('textarea,input[data-prompt-context]').forEach(attach);
  }
  function schedule(){if(!scheduled){scheduled=true;queueMicrotask(scan);}}
  function mount(){
    scan();new MutationObserver(records=>{if(records.some(r=>r.type==='childList'||r.target.matches?.('textarea,input,[data-prompt-context]')||r.attributeName==='lang'))schedule();}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled','readonly','data-prompt-context','lang']});
    document.addEventListener('change',event=>{if(event.target.matches('select,input[type=radio]')&&!event.target.closest('[data-prompt-assistant-ui]'))for(const s of states)invalidateContext(s);},true);
    document.addEventListener('close',event=>{for(const s of states)if(event.target.contains(s.field))invalidateContext(s);},true);
    window.addEventListener('hashchange',()=>{for(const s of states)invalidateContext(s);});
  }
  window.PhotokiaPromptAssistant={scan:schedule};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
