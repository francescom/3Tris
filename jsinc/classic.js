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
		C.idle+=dt;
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
	render3DFrame(ctx);

	FieldRotationX=RealX;
	FieldRotationY=RealY;
}

// From cells to the coordinates of the engine
function CellX(x) { return (x-GameCellsXY/2)*GameCellWidth; }
function CellZ(z) { return z*GameCellWidth; }

function DrawPiece() {
	var M=Motion,i,c,p=M.position;
	var Fill='rgba(255,255,100,.05)',Stroke='rgba(255,255,0,.2)';
	var Turning=MotionTurning();
	var R=QuatMatrix(Turning?M.turn:M.target);
	var Size=M.grow*GameCellWidth;
	for(i=0;i<M.cubes.length;i++) {
		c=M.cubes[i];
		var x=CellX(p[0])+(R[0]*c[0]+R[1]*c[1]+R[2]*c[2])*Size;
		var y=CellX(p[1])+(R[3]*c[0]+R[4]*c[1]+R[5]*c[2])*Size;
		var z=CellZ(p[2])+(R[6]*c[0]+R[7]*c[1]+R[8]*c[2])*Size;
		if(Turning) DrawTurnedCube(x,y,z,Size/2,R,Fill,Stroke);
		else DrawCube(ctx,x,y,z,Size,Size,Size,Fill,Stroke);
	}
}

// DrawCube makes only straight cubes: this one has any orientation
function DrawTurnedCube(x,y,z,Half,R,Fill,Stroke) {
	for(var Axis=0;Axis<3;Axis++) for(var Side=-1;Side<=1;Side+=2) {
		var U=(Axis+1)%3,V=(Axis+2)%3;
		// Like DrawCube, without the face that looks at the bottom
		if(R[6+Axis]*Side>.8) continue;
		var P=CreatePoly(Stroke,CanvasColorTint(Fill,-10));
		for(var i=0;i<4;i++) {
			var a=(i==0 || i==3)?-1:1,b=(i<2)?-1:1;
			AddPointToPoly(P,
				x+(R[Axis]*Side+R[U]*a+R[V]*b)*Half,
				y+(R[3+Axis]*Side+R[3+U]*a+R[3+V]*b)*Half,
				z+(R[6+Axis]*Side+R[6+U]*a+R[6+V]*b)*Half);
		}
		CollectPolygon(P);
	}
}

// Like a colored light on what is behind. Only the outline: no faces between its cubes
function DrawLanding() {
	var z=LandingZ(),W=GameCellWidth,Taken={},i,k,c;
	var Fill='rgba(255,140,40,.07)',Stroke='rgba(255,150,50,.22)';
	for(i=0;i<GameShape.length;i++) Taken[GameShape[i].join()]=true;
	for(i=0;i<GameShape.length;i++) {
		c=GameShape[i];
		for(var Axis=0;Axis<3;Axis++) for(var Side=0;Side<=1;Side++) {
			var Near=[c[0],c[1],c[2]];
			Near[Axis]+=Side?1:-1;
			if(Taken[Near.join()]) continue;
			var P=CreatePoly(Stroke,Fill);
			for(k=0;k<4;k++) {
				var v=[c[0],c[1],c[2]];
				v[Axis]+=Side;
				if(k==1 || k==2) v[(Axis+1)%3]++;
				if(k>1) v[(Axis+2)%3]++;
				AddPointToPoly(P,CellX(GameX+v[0]),CellX(GameY+v[1]),CellZ(z+v[2]));
			}
			CollectPolygon(P);
		}
	}
	// Browsers that do not know "screen" just draw it normally
	ctx.globalCompositeOperation='screen';
	render3DFrame(ctx);
	ctx.globalCompositeOperation='source-over';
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
