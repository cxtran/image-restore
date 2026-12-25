(() => {
  'use strict';
  const styles = [
    {id:'classical',name:'Classical',hint:'Expressive piano and gentle strings; elegant and natural.',prompt:'Create an elegant classical-style accompaniment with expressive piano, gentle strings and a natural concert-room sound. Keep the music graceful and supportive, with restrained percussion.'},
    {id:'pop',name:'Pop',hint:'Bright, polished and catchy, with a clear beat.',prompt:'Create a polished pop accompaniment with bright keyboards, clean guitar, warm bass and a clear, steady drum beat. Give the chorus a fuller sound while keeping the verses lighter and the singing easy to hear.'},
    {id:'ballad',name:'Ballad',hint:'Soft, emotional piano with a gentle build.',prompt:'Create a warm, emotional ballad accompaniment led by soft piano, gentle strings and light drums. Begin quietly and build naturally toward the later choruses without overpowering the singing.'},
    {id:'acoustic',name:'Acoustic',hint:'Natural guitar and light percussion; intimate and relaxed.',prompt:'Create an intimate acoustic accompaniment with natural acoustic guitar, warm bass and light hand percussion. Keep the sound simple, relaxed and close, with plenty of space around the singing.'},
    {id:'jazz',name:'Jazz',hint:'Warm piano, rounded bass and soft brushed drums.',prompt:'Create a mellow jazz-style accompaniment with warm piano, rounded upright bass, soft brushed drums and subtle guitar. Keep the playing tasteful and relaxed, with gentle musical movement behind the singing.'},
    {id:'rock',name:'Rock',hint:'Electric guitars and punchy drums; energetic and full.',prompt:'Create an energetic rock accompaniment with electric guitars, strong bass and punchy drums. Use lighter guitar textures in the verses and a fuller band sound in the choruses, while keeping the singing clear.'},
    {id:'electronic',name:'Electronic',hint:'Modern synths and electronic beats, with a clean sound.',prompt:'Create a modern electronic accompaniment with smooth synths, warm bass and clean electronic drums. Keep the atmosphere spacious and the beat supportive, with a fuller sound in the choruses.'},
    {id:'bolero',name:'Vietnamese bolero',hint:'Gentle guitar and a nostalgic Vietnamese ballad feel.',prompt:'Create a gentle Vietnamese bolero-style accompaniment with nylon-string guitar, warm keyboard, soft bass and restrained percussion. Give it a nostalgic, tender feeling and keep the singing clearly in front.'},
    {id:'cinematic',name:'Cinematic',hint:'Piano and sweeping strings; spacious and dramatic.',prompt:'Create a cinematic accompaniment with expressive piano, broad string textures, warm bass and restrained percussion. Build a spacious, emotional atmosphere and let the music grow naturally around the singing.'},
    {id:'lofi',name:'Lo-fi',hint:'Soft keys, mellow drums and a relaxed background feel.',prompt:'Create a relaxed lo-fi accompaniment with soft keyboard sounds, mellow bass, understated drums and a warm, lightly textured sound. Keep it calm and unobtrusive, with the singing as the focus.'}
  ];
  const arrangementPrompt=template=>template.prompt+" Change only the instrumental backing. Follow the original song's timing and structure, and leave clear space for the existing singing.";
  const songPrompt=template=>template.prompt.replace(/\baccompaniment\b/g,'song')+' Use clear, expressive vocals and follow the supplied lyrics.';
  window.PhotokiaMusicTemplates=Object.freeze({styles:Object.freeze(styles.map(template=>Object.freeze(template))),arrangementPrompt,songPrompt});
})();
