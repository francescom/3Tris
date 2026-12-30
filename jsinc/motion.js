///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         MOTION: smooth movements of the falling piece and of the view
///				The rules move the piece at once, here it follows them gently.
///				Shared by all the graphics. Positions are in cells, in game
///				coordinates; quaternions are [x,y,z,w]
//
//

var Motion={
	count:-1,			// the piece it is following
	turns:0,			// how many of its rotations it knows
	cubes:[],			// the 4 cubes, as they were before any rotation
	position:[0,0,0],	// center of the piece
	turn:[0,0,0,1],
	target:[0,0,0,1],
	grow:1,				// size: a new piece appears growing
	lost:0,				// from 0 to 1: the last piece lights up
	tilt:[0,0],			// view, follows FieldRotationX and Y
	flashes:[]			// layers just completed: {z:depth,power:from 1 to 0}
};

function QuatMul(a,b) {
	return [
		a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],
		a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
		a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],
		a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
}

function QuatTowards(a,b,k) {
	var s=(a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3]<0)?-1:1;
	var q=[],l=0,i;
	for(i=0;i<4;i++) {
		q[i]=a[i]+(b[i]*s-a[i])*k;
		l+=q[i]*q[i];
	}
	l=Math.sqrt(l);
	for(i=0;i<4;i++) q[i]/=l;
	return q;
}

// By rows
function QuatMatrix(q) {
	var x=q[0],y=q[1],z=q[2],w=q[3];
	return [
		1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w),
		2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w),
		2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)];
}

// The rotations of 3tris_draw.js
function QuatOfRotation(R) {
	var s=Math.SQRT1_2;
	if(R[0]=="x") return [R[1]*s,0,0,s];
	if(R[0]=="y") return [0,-R[1]*s,0,s];
	return [0,0,-R[1]*s,s];
}

function MotionUpdate(dt) {
	var M=Motion,i,k;

	k=1-Math.exp(-dt*10);
	M.tilt[0]+=(FieldRotationX-M.tilt[0])*k;
	M.tilt[1]+=(FieldRotationY-M.tilt[1])*k;

	for(i=M.flashes.length-1;i>=0;i--) {
		M.flashes[i].power-=dt*2;
		if(M.flashes[i].power<=0) M.flashes.splice(i,1);
	}
	while(GameClearedLayers.length) M.flashes.push({z:GameCellsZ-1-GameClearedLayers.shift(),power:1});

	M.lost=GAME_LOST?Math.min(1,M.lost+dt*3):0;

	if(!GameShape) return;
	var To=[GameX+.5,GameY+.5,GameZ+.5];
	if(M.count!=GamePieceCount) {
		M.count=GamePieceCount;
		M.turns=0;
		M.turn=[0,0,0,1];
		M.target=[0,0,0,1];
		M.position=To;
		M.grow=.3;
		M.cubes=DupArray(Shapes[GameShapeId]);
	}
	while(M.turns<GameRotations.length) M.target=QuatMul(QuatOfRotation(GameRotations[M.turns++]),M.target);
	k=1-Math.exp(-dt*18);
	for(i=0;i<3;i++) M.position[i]+=(To[i]-M.position[i])*k;
	M.turn=QuatTowards(M.turn,M.target,k);
	M.grow=Math.min(1,M.grow+dt*5);
}

// The 12 edges of each cube, each one only once. Those shared by an even number of
// cubes are on a flat surface, or inside: they are the inner lines, shown as much as
// the option says. One cube is an outer edge, three make a corner: always visible
function PieceEdges(Cubes) {
	var Found={},Out=[],i,Axis,a,b;
	for(i=0;i<Cubes.length;i++) for(Axis=0;Axis<3;Axis++) for(a=-.5;a<1;a++) for(b=-.5;b<1;b++) {
		var From=[Cubes[i][0],Cubes[i][1],Cubes[i][2]];
		From[Axis]-=.5;
		From[(Axis+1)%3]+=a;
		From[(Axis+2)%3]+=b;
		var Key=Axis+":"+From.join();
		if(Found[Key]) {
			Found[Key].inner=!Found[Key].inner;
			continue;
		}
		var To=[From[0],From[1],From[2]];
		To[Axis]+=1;
		Found[Key]={from:From,to:To,inner:false};
		Out.push(Found[Key]);
	}
	return Out;
}

function HasCube(Cubes,x,y,z) {
	for(var i=0;i<Cubes.length;i++) if(Cubes[i][0]==x && Cubes[i][1]==y && Cubes[i][2]==z) return true;
	return false;
}

// Is the piece still turning?
function MotionTurning() {
	var a=Motion.turn,b=Motion.target;
	return Math.abs(a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3])<.9999;
}

function LandingVisible() {
	return SHOW_LANDING && GAME_IN_PLAY && GameShape!=null && LandingZ()>GameZ;
}


///////         FRAMES, also on old browsers

function NextFrame(Fn) {
	if(window.requestAnimationFrame) window.requestAnimationFrame(Fn);
	else setTimeout(Fn,16);
}

function FrameTime() {
	return (window.performance && performance.now)?performance.now():getTimer();
}

function ShowSpeed(Txt) {
	if(!/[?&]fps\b/.test(location.search)) return;
	var Box=document.getElementById("fps");
	if(!Box) {
		Box=document.createElement("div");
		Box.id="fps";
		document.body.appendChild(Box);
	}
	Box.innerHTML=Txt;
}
