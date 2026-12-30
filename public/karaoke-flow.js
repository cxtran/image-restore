/* Karaoke-only controls. These never write cover directions or project lyrics. */
window.createKaraokeFlow=function(options){
  const el=id=>document.getElementById(id),panel=el('songPanel-karaoke');
  const mode=document.createElement('div');mode.className='karaoke-workflow-choice';
  mode.innerHTML='<div><label for="karaokeCreationMode">How would you like to create?</label><p class="remix-help">Let the studio handle every step, or review each stage yourself.</p></div><select id="karaokeCreationMode" form="karaokeExportForm"><option value="automatic">One-click · create the complete video</option><option value="manual" selected>Guided · upload, prepare and review each stage</option></select><button id="karaokeOneClickMode" type="button">Use one-click creation</button>';
  const quick=document.createElement('section');quick.className='karaoke-quick';quick.id='karaokeQuick';
  quick.innerHTML='<h2>Choose your video’s look</h2><p id="karaokeAutomaticHelp" class="remix-help">Choose a visual style, then create your karaoke video. The studio prepares the backing track, lyrics and timing automatically. Review the finished lyrics for recognition errors.</p>';
  options.guide.after(mode);panel.prepend(quick);
  const source=document.querySelector('.remix-source'),sourceDetails=document.createElement('details'),sourceSummary=document.createElement('summary');sourceDetails.className='karaoke-source-details';sourceDetails.append(sourceSummary);for(const child of [...source.childNodes])sourceDetails.append(child);source.append(sourceDetails);let previousAuto=false,lastSource='';
  const move=(id,target)=>{const field=el(id),wrapped=field.closest('label'),label=panel.querySelector('label[for="'+id+'"]');if(wrapped)target.append(wrapped);else{if(label)target.append(label);target.append(field);}};
  const basics=document.createElement('div');basics.className='karaoke-quick-basics';quick.append(basics);for(const id of ['karaokeTitle','karaokeLanguage']){const field=document.createElement('div');basics.append(field);move(id,field);}
  quick.append(options.visualMode);
  const theme=document.createElement('div');theme.id='karaokeThemeFields';quick.append(theme);
  move('karaokeSceneStyle',theme);theme.append(el('karaokeSceneStyleHelp'));move('karaokeSceneDirection',theme);
  const assist=document.createElement('div');assist.className='karaoke-prompt-assist';assist.innerHTML='<button id="karaokePromptAssist" type="button" class="ghost">Improve my visual prompt</button><p id="karaokePromptStatus" class="remix-help" role="status"></p><div id="karaokePromptSuggestion" hidden><label for="karaokeSuggestedPrompt">Suggested visual direction</label><textarea id="karaokeSuggestedPrompt" readonly rows="4" form="karaokeExportForm"></textarea><button id="karaokePromptApply" type="button" class="ghost">Use this suggestion</button></div>';theme.append(assist);
  const details=document.createElement('details');details.className='karaoke-disclosure';details.innerHTML='<summary>Models and output · Auto recommended</summary><p class="remix-help">Theme controls the visual style. The image model draws scenes; the animation model adds motion. Auto prefers the tested ComfyUI five-second Wan2.2 I2V workflow at 704×400. Choose the 480p or 720p presets for more detail.</p>';
  quick.append(details);details.append(el('karaokeSceneModel').closest('.remix-transcription-options'));el('karaokeSceneModel').prepend(new Option('Auto · compatible scene model','auto'));el('karaokeVideoModel').prepend(new Option('Auto · recommended installed model','auto'));details.append(el('karaokeVideoOptions'));details.append(el('karaokeHeight').closest('.remix-transcription-options'));move('karaokeCharacterBackground',details);
  const reference=panel.querySelector('label[for="karaokeReferenceFile"]')?.closest('details');if(reference)quick.append(reference);
  for(const node of panel.querySelectorAll('.karaoke-disclosure'))if(node.children.length===1&&node.firstElementChild.tagName==='SUMMARY')node.remove();
  const create=document.createElement('button');create.id='karaokeAutoCreate';create.type='button';create.textContent='Create karaoke';quick.append(create);
  let promptBusy=false,version=0;
  const automatic=()=>el('karaokeCreationMode').value==='automatic';
  el('karaokeCreationMode').onchange=()=>options.changeMode();create.onclick=()=>options.create();
  el('karaokeOneClickMode').onclick=()=>{el('karaokeCreationMode').value='automatic';options.changeMode();};
  el('karaokePromptAssist').onclick=async()=>{
    const state=options.state(),prompt=el('karaokeSceneDirection').value.trim();if(!state.project||promptBusy||!prompt)return;
    const own=++version,id=state.project.id,key=state.sourceKey;promptBusy=true;el('karaokePromptSuggestion').hidden=true;el('karaokePromptStatus').textContent='Refining your visual idea…';options.sync();
    try{const result=await options.api('/api/audio/remixes/'+id+'/karaoke/prompt-assist',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,theme:el('karaokeSceneStyle').value,language:el('karaokeLanguage').value})});const now=options.state();if(own!==version||now.project?.id!==id||now.sourceKey!==key)return;el('karaokeSuggestedPrompt').value=result.suggestion;el('karaokePromptSuggestion').hidden=false;el('karaokePromptStatus').textContent='Review the suggestion, then use it if you like. Your current text is unchanged.';}
    catch(error){if(own===version)el('karaokePromptStatus').textContent=error.message;}
    finally{if(own===version){promptBusy=false;options.sync();}}
  };
  el('karaokePromptApply').onclick=()=>{el('karaokeSceneDirection').value=el('karaokeSuggestedPrompt').value;el('karaokePromptSuggestion').hidden=true;el('karaokePromptStatus').textContent='Suggested direction applied.';options.dirty();};
  return {automatic,restore(settings){el('karaokeCreationMode').value=settings.creation_mode==='automatic'?'automatic':'manual';},reset(preserveMode=false){version++;promptBusy=false;if(!preserveMode)el('karaokeCreationMode').value='manual';el('karaokePromptSuggestion').hidden=true;el('karaokeSuggestedPrompt').value='';el('karaokePromptStatus').textContent='';},sync(locked){
    const state=options.state(),enabled=state.guideStarted&&automatic();document.body.classList.toggle('karaoke-automatic',enabled);
    const ready=!!state.materials?.source_ready,sourceVersion=state.sourceKey+':'+ready;document.body.classList.toggle('karaoke-has-source',ready);sourceSummary.hidden=!enabled;sourceSummary.textContent=ready?'Song · '+(state.project?.tracks?.source?.name||state.project?.name):'Upload your song';if(enabled&&(!previousAuto||lastSource!==sourceVersion))sourceDetails.open=!ready;else if(!enabled)sourceDetails.open=true;previousAuto=enabled;lastSource=sourceVersion;
    mode.hidden=!state.guideStarted;quick.hidden=state.guideStarted&&!automatic()&&!state.allTools&&state.wizardStage!==3;
    if(state.allTools&&!automatic())for(const disclosure of quick.querySelectorAll('details'))disclosure.open=true;
    if(enabled){
      for(const tab of document.querySelectorAll('[data-music-tab]')){const selected=tab.dataset.musicTab==='karaoke';tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;el(tab.getAttribute('aria-controls')).hidden=!selected;}
      history.replaceState(null,'','#karaoke');
    }
    el('karaokeCreationMode').disabled=locked&&!!state.project;el('karaokeOneClickMode').hidden=automatic();el('karaokeOneClickMode').disabled=el('karaokeCreationMode').disabled;el('karaokeAutomaticHelp').hidden=!automatic();create.hidden=!automatic();create.disabled=locked||promptBusy||!state.materials?.source_ready;create.textContent=state.active?'Creating karaoke…':'Create karaoke · one click';
    el('karaokePromptAssist').disabled=locked||promptBusy||!el('karaokeSceneDirection').value.trim();el('karaokePromptAssist').textContent=promptBusy?'Refining visual prompt…':'Improve my visual prompt';el('karaokePromptApply').disabled=locked||promptBusy;theme.hidden=el('karaokeStyle').value!=='dynamic';
    if(enabled){document.body.classList.remove('karaoke-wizard');options.guide.hidden=true;options.footer.hidden=true;for(const [index,section]of options.stages.entries())section.hidden=index!==2;el('karaokeCreate').hidden=true;options.preview.hidden=true;options.missing.hidden=true;options.summary.hidden=true;document.querySelector('.hero h1').textContent='Karaoke studio';el('heroSubtitle').textContent='Choose a look and create a TV-ready karaoke video.';}
    else{el('karaokeCreate').hidden=false;options.preview.hidden=false;options.summary.hidden=false;}
    window.PhotokiaActivity?.set('karaoke-prompt',{active:promptBusy,label:'Refining karaoke visual prompt',percent:null});
  }};
};
