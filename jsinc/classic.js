///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         CLASSIC GRAPHICS: the original 3Tris look, with js_3d_engine.js
///				Only draws: rules and state are in 3tris.js
//
//

var Classic={
	canvas:document.getElementById("canvas"),
	running:false,
	light:false,		// for slow devices: fewer frames, fewer pixels
	idle:0,
	last:0,
	meterTime:0,
	meterFrames:0,
	slowTimes:0
};

Classic.start=function() {
	if(this.running) return;
	this.running=true;
	this.last=FrameTime();
	this.wake();
	NextFrame(ClassicFrame);
};

Classic.stop=function() {
	this.running=false;
};

// Something changed while the game is stopped
Classic.wake=function() {
	this.idle=0;
	this.meterTime=-.5;
	this.meterFrames=0;
};

function ClassicFrame() {
	var C=Classic;
	if(!C.running) return;
	NextFrame(ClassicFrame);

	var Now=FrameTime(),dt=(Now-C.last)/1000;
	if(C.light && dt<.036) return;
	C.last=Now;
	if(GAME_HALTED) {
		C.idle+=Math.min(dt,.1);	// as much as the animations advance
		if(C.idle>1.5) return;
	} else {
		C.idle=0;
		ClassicMeter(Math.min(dt,.5));
	}
	dt=Math.max(0,Math.min(dt,.1));
	MotionUpdate(dt);
	ClassicDraw();
}

function ClassicMeter(dt) {
	var C=Classic;
	C.meterTime+=dt;
	if(C.meterTime<=0) return;
	C.meterFrames++;
	if(C.meterTime<1 || C.meterFrames<5) return;
	var ms=C.meterTime/C.meterFrames*1000;
	ShowSpeed(Math.round(1000/ms)+" fps - classic"+(C.light?" light":""));
	C.meterTime=0;
	C.meterFrames=0;
	C.slowTimes=(ms>30)?C.slowTimes+1:0;
	if(!C.light && C.slowTimes>=2) {
		C.light=true;
		MyCanvasEventResize();
	}
}

function ClassicDraw() {
	if(!ctx || !GameGrid.length) return;
	GameLayout();

	// The engine reads the view from these
	var RealX=FieldRotationX,RealY=FieldRotationY;
	FieldRotationX=Motion.tilt[0];
	FieldRotationY=Motion.tilt[1];

	ctx.fillStyle='rgb(0,0,0)';
	ctx.fillRect(0,0,MaxW,MaxH);
	ctx.strokeStyle='rgba(255,255,255,.5)';
	new3DFrame();
	DrawBack(GameWidth,GameCellsZ*GameCellWidth,GameCellsXY,GameCellsZ,FieldRotationY,FieldRotationX);
	DrawFlashes();
	DrawGrid();
	render3DFrame(ctx);
	if(LandingVisible()) DrawLanding();
	if(GameShape) DrawPiece();

	FieldRotationX=RealX;
	FieldRotationY=RealY;
}

// From cells to the coordinates of the engine
function CellX(x) { return (x-GameCellsXY/2)*GameCellWidth; }
function CellZ(z) { return z*GameCellWidth; }

function DrawPiece() {
	var M=Motion,p=M.position;
	DrawSolid(M.cubes,[CellX(p[0]),CellX(p[1]),CellZ(p[2])],QuatMatrix(MotionTurning()?M.turn:M.target),
		M.grow*GameCellWidth,'rgba(255,'+Math.round(255-25*M.lost)+','+Math.round(100-40*M.lost)+','+(.05+.5*M.lost)+')',
		'255,255,'+Math.round(170*M.lost),.42+.58*M.lost);
}

// Like a colored light on what is behind
function DrawLanding() {
	// Browsers that do not know "screen" just draw it normally
	ctx.globalCompositeOperation='screen';
	DrawSolid(GameShape,[CellX(GameX+.5),CellX(GameY+.5),CellZ(LandingZ()+.5)],[1,0,0,0,1,0,0,0,1],
		GameCellWidth,'rgba(255,140,40,.07)','255,150,50',.36);
	ctx.globalCompositeOperation='source-over';
}

// Some cubes joined in one solid: center and size are in the coordinates of the
// engine, R is its rotation. No faces between the cubes, and each edge only once
function DrawSolid(Cubes,Center,R,Size,Fill,Color,Alpha) {
	function Place(v) {
		return [
			Center[0]+(R[0]*v[0]+R[1]*v[1]+R[2]*v[2])*Size,
			Center[1]+(R[3]*v[0]+R[4]*v[1]+R[5]*v[2])*Size,
			Center[2]+(R[6]*v[0]+R[7]*v[1]+R[8]*v[2])*Size];
	}
	var i,k,c,Axis,Side;
	for(i=0;i<Cubes.length;i++) for(Axis=0;Axis<3;Axis++) for(Side=-1;Side<=1;Side+=2) {
		c=Cubes[i];
		var Near=[c[0],c[1],c[2]];
		Near[Axis]+=Side;
		// The face that looks at the bottom has never been there
		if(R[6+Axis]*Side>.8 || HasCube(Cubes,Near[0],Near[1],Near[2])) continue;
		var P=CreatePoly(false,Fill);
		for(k=0;k<4;k++) {
			var v=[c[0],c[1],c[2]];
			v[Axis]+=Side/2;
			v[(Axis+1)%3]+=(k==1 || k==2)?.5:-.5;
			v[(Axis+2)%3]+=(k>1)?.5:-.5;
			P.points.push(Place(v));
		}
		CollectPolygon(P);
	}
	render3DFrame(ctx);

	var Edges=PieceEdges(Cubes);
	ctx.lineCap='round';
	for(var Inner=0;Inner<2;Inner++) {
		var Strength=Alpha*(Inner?INNER_LINES:1);
		if(Strength<=0) continue;
		// All in one path: where lines meet or cross they do not get stronger
		ctx.beginPath();
		ctx.strokeStyle='rgba('+Color+','+Strength.toFixed(3)+')';
		for(i=0;i<Edges.length;i++) {
			if(Edges[i].inner!=!!Inner) continue;
			var A=Place(Edges[i].from),B=Place(Edges[i].to);
			moveTo3D(ctx,A[0],A[1],A[2]);
			lineTo3D(ctx,B[0],B[1],B[2]);
		}
		ctx.stroke();
	}
	ctx.lineCap='butt';
}

// Completed layers: a ring of light on the walls (the blocks are in LayerColors)
function DrawFlashes() {
	for(var i=0;i<Motion.flashes.length;i++) {
		var F=Motion.flashes[i],W=GameWidth/2;
		for(var k=0;k<2;k++) {
			var z=CellZ(F.z+k),P=CreatePoly('rgba(255,220,120,'+(F.power*.8).toFixed(3)+')',false);
			AddPointToPoly(P,-W,-W,z);
			AddPointToPoly(P,W,-W,z);
			AddPointToPoly(P,W,W,z);
			AddPointToPoly(P,-W,W,z);
			renderPoly(ctx,P);
		}
	}
}

// Same tints of DrawCube, computed once for each layer
var LayerColorsCache=[];
function LayerColors(i) {
	var C=Avg3Color([80,80,64],[32,64,128],[200,0,0],GameCellsZ-i,GameCellsZ),Glow=0;
	for(var k=0;k<Motion.flashes.length;k++) {
		var d=GameCellsZ-1-i-Motion.flashes[k].z;
		Glow=Math.max(Glow,Motion.flashes[k].power*Math.exp(-d*d*.8)*.7);
	}
	if(!Glow && LayerColorsCache[i]) return LayerColorsCache[i];
	if(Glow) C=AvgColor([255,220,120],C,Glow,1);
	C=ArrayColor2Canvas([Math.round(C[0]),Math.round(C[1]),Math.round(C[2])],1);
	var Out={
		stroke:CanvasColorTint(C,-40),
		bottom:CanvasColorTint(C,-40),
		top:CanvasColorTint(C,-10),
		right:CanvasColorTint(C,-30),
		left:CanvasColorTint(C,-10),
		front:CanvasColorTint(C,10),
		light:CanvasColorTint(C,20)
	};
	if(!Glow) LayerColorsCache[i]=Out;
	return Out;
}

function DrawGrid() {
	// Where the eye is, to skip the faces that look away
	var Sx=Math.sin(FieldRotationX),Cx=Math.cos(FieldRotationX);
	var Sy=Math.sin(FieldRotationY),Cy=Math.cos(FieldRotationY);
	var EyeX=-1000*Cx*Sy,EyeY=-1000*Sx;
	var W=GameCellWidth,H=W/2;

	function Face(Stroke,Fill,Pts) {
		var P=CreatePoly(Stroke,Fill);
		P.points=Pts;
		CollectPolygon(P);
	}

	for(var i=0;i<GameCellsZ+6;i++) {
		var C=null;
		for(var j=0;j<GameCellsXY;j++) for(var k=0;k<GameCellsXY;k++) {
			if(!(GetGrid(j,k,i)>0)) continue;
			if(!C) C=LayerColors(i);
			var x=CellX(j+.5),y=CellX(k+.5),z=CellZ(GameCellsZ-1-i+.5);
			var x0=x-H,x1=x+H,y0=y-H,y1=y+H,z0=z-H,z1=z+H;
			// Faces between two blocks are not visible, nor those against the walls
			if(EyeY>y1 && !GetGrid(j,k+1,i)) Face(C.stroke,C.bottom,[[x1,y1,z1],[x0,y1,z1],[x0,y1,z0],[x1,y1,z0]]);
			if(EyeY<y0 && !GetGrid(j,k-1,i)) Face(C.stroke,C.top,[[x1,y0,z1],[x0,y0,z1],[x0,y0,z0],[x1,y0,z0]]);
			if(EyeX>x1 && !GetGrid(j+1,k,i)) Face(C.stroke,C.right,[[x1,y1,z1],[x1,y0,z1],[x1,y0,z0],[x1,y1,z0]]);
			if(EyeX<x0 && !GetGrid(j-1,k,i)) Face(C.stroke,C.left,[[x0,y1,z1],[x0,y0,z1],[x0,y0,z0],[x0,y1,z0]]);
			var Above=GetGrid(j,k,i+1);
			if(!Above || Above==99) {
				Face(C.stroke,C.front,[[x1,y1,z0],[x1,y0,z0],[x0,y0,z0],[x0,y1,z0]]);
				Face(false,C.light,[[x0+1,y1-1,z0-8],[x0+1,y0+1,z0-8],[x1-1,y0+1,z0-8],[x0+6,y0+6,z0-8]]);
			}
		}
	}
}
