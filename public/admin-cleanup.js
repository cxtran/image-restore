(() => {
  'use strict';
  const el=id=>document.getElementById(id), panel=el('adminCleanupPanel');
  if(!panel)return;
  let plan=null, busy=false, expiry;
  const tr=(en,vi)=>document.documentElement.lang==='vi'?vi:en;
  const bytes=value=>{let n=Number(value)||0,i=0;const units=['B','KB','MB','GB','TB'];while(n>=1024&&i<4){n/=1024;i++;}return `${n.toFixed(i?1:0)} ${units[i]}`;};
  const boxes=[el('cleanupPhotos'),el('cleanupCache'),el('cleanupDocker')];
  const selected=()=>boxes.filter(box=>box.checked&&!box.disabled).map(box=>box.value);
  function updateButton(){el('cleanupRun').disabled=busy||!plan||Date.now()>=plan.expires||!selected().length;}
  function language(){
    const labels={cleanupTitle:['Storage cleanup','Dọn dẹp bộ nhớ'],cleanupScan:['Scan storage','Quét bộ nhớ'],cleanupRun:['Clean selected','Dọn mục đã chọn'],cleanupPhotosTitle:['Unused photos','Ảnh không dùng'],cleanupCacheTitle:['Unused cache','Bộ nhớ đệm không dùng'],cleanupDockerTitle:['Docker images','Docker image'],cleanupExamplesTitle:['Sample files from this scan','Ví dụ tệp trong lần quét này'],cleanupDescription:['Scan first, then remove unused files older than 24 hours. Originals, saved versions, generation recipes and active jobs are preserved.','Quét trước, rồi xóa tệp không dùng cũ hơn 24 giờ. Giữ ảnh gốc, phiên bản đã lưu, cài đặt tạo ảnh và tác vụ đang chạy.']};
    for(const [id,values] of Object.entries(labels))el(id).textContent=tr(...values);
    el('cleanupPhotosInfo').textContent=tr('Unreferenced photos and thumbnails older than 24 hours.','Ảnh và ảnh thu nhỏ không còn được tham chiếu, cũ hơn 24 giờ.');
    el('cleanupCacheInfo').textContent=tr('Expired finished sessions and orphaned temporary files.','Phiên xử lý đã hoàn tất và hết hạn, cùng tệp tạm không dùng.');
    el('cleanupDockerInfo').textContent=plan&&!plan.docker.available?tr(plan.docker.reason,'Chưa cấu hình hoặc không kết nối được dịch vụ dọn Docker.'):tr('Dangling images only. Tagged images, containers and volumes are kept.','Chỉ Docker image không gắn thẻ và không dùng. Giữ image có thẻ, container và volume.');
  }
  boxes.forEach(box=>box.addEventListener('change',updateButton));
  async function refreshScan(summary='',selectDefaults=true){
    plan=null;clearTimeout(expiry);boxes.forEach(box=>{box.disabled=true;box.checked=false;});updateButton();
    for(const id of ['cleanupPhotosCount','cleanupCacheCount','cleanupDockerCount'])el(id).textContent='—';
    el('cleanupExamplesWrap').hidden=true;
    el('cleanupStatus').textContent=[summary,tr('Updating storage status…','Đang cập nhật trạng thái bộ nhớ…')].filter(Boolean).join(' ');
    try{
      plan=await api('/api/admin/cleanup/scan');
      for(const [box,category] of [[boxes[0],'photos'],[boxes[1],'cache']]){box.disabled=!plan[category].count;box.checked=selectDefaults&&!box.disabled;el(category==='photos'?'cleanupPhotosCount':'cleanupCacheCount').textContent=`${plan[category].count} · ${bytes(plan[category].bytes)}`;}
      boxes[2].disabled=!plan.docker.available||!plan.docker.count;el('cleanupDockerCount').textContent=plan.docker.available?String(plan.docker.count):tr('Unavailable','Chưa sẵn sàng');
      const list=el('cleanupExamples');list.replaceChildren();for(const item of plan.examples){const li=document.createElement('li');li.textContent=`${item.name} · ${bytes(item.bytes)}`;list.append(li);}el('cleanupExamplesWrap').hidden=!plan.examples.length;
      el('cleanupStatus').textContent=summary?`${summary} ${tr('Storage status updated.','Đã cập nhật trạng thái bộ nhớ.')}`:tr('Scan complete. Choose categories and review before cleaning. This scan expires in 10 minutes.','Đã quét xong. Chọn và kiểm tra trước khi dọn. Lần quét có hiệu lực trong 10 phút.');language();
      expiry=setTimeout(()=>{plan=null;updateButton();el('cleanupStatus').textContent=tr('Scan expired. Scan storage again.','Lần quét đã hết hạn. Vui lòng quét lại.');},Math.max(0,plan.expires-Date.now()));
    }catch(error){plan=null;el('cleanupStatus').textContent=[summary,tr('Could not refresh storage status.','Không thể cập nhật trạng thái bộ nhớ.'),error.message].filter(Boolean).join(' ');}
  }
  el('cleanupScan').addEventListener('click',async()=>{
    if(busy)return;busy=true;el('cleanupScan').disabled=true;
    try{await refreshScan();}finally{busy=false;el('cleanupScan').disabled=false;updateButton();}
  });
  el('cleanupRun').addEventListener('click',async()=>{
    if(busy||!plan)return;
    const categories=selected(),snapshot=plan;
    const files=categories.filter(c=>c!=='docker').reduce((n,c)=>n+snapshot[c].count,0);
    const docker=categories.includes('docker')?snapshot.docker.count:0;
    busy=true;el('cleanupScan').disabled=true;updateButton();
    const confirmed=await askConfirm(tr(`Remove up to ${files} scanned unused files and ${docker} dangling Docker images? Saved photos, recipes and Docker volumes will be kept.`,`Xóa tối đa ${files} tệp không dùng và ${docker} Docker image đã quét? Giữ ảnh đã lưu, cài đặt tạo ảnh và Docker volume.`));
    if(!confirmed){busy=false;el('cleanupScan').disabled=false;updateButton();return;}
    let summary='';
    try{
      const result=await api('/api/admin/cleanup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:snapshot.token,categories,confirm:true})});
      const dockerFailures=result.docker?.failed?.length||0;
      summary=tr(`Removed ${result.deletedFiles} files (${bytes(result.reclaimedBytes)}), ${result.docker?.deleted||0} Docker images. Skipped ${result.skipped+(result.docker?.skipped||0)}; failed ${result.failed.length+dockerFailures}. `,`Đã xóa ${result.deletedFiles} tệp (${bytes(result.reclaimedBytes)}) và ${result.docker?.deleted||0} Docker image. Bỏ qua ${result.skipped+(result.docker?.skipped||0)}; lỗi ${result.failed.length+dockerFailures}. `);
    }catch(error){summary=error.message;}
    finally{await refreshScan(summary.trim(),false);busy=false;el('cleanupScan').disabled=false;updateButton();}
  });
  new MutationObserver(language).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});language();
})();
