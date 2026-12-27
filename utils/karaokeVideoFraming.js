function blackBorderCrop(rgb,width,height){
 if(!Buffer.isBuffer(rgb)||rgb.length<width*height*3)return null;
 const limit=Math.floor(height*.2),isBlack=y=>{let count=0;for(let x=0;x<width;x++){const i=(y*width+x)*3;if(rgb[i]<=12&&rgb[i+1]<=12&&rgb[i+2]<=12)count++;}return count>=width*.995;};
 let top=0,bottom=0;while(top<limit&&isBlack(top))top++;while(bottom<limit&&isBlack(height-1-bottom))bottom++;
 if(top===limit)top=0;if(bottom===limit)bottom=0;if(top<4)top=0;if(bottom<4)bottom=0;top-=top%2;const croppedHeight=Math.floor((height-top-bottom)/2)*2;
 return top||bottom?{x:0,y:top,width,height:croppedHeight}:null;
}
module.exports={blackBorderCrop};
