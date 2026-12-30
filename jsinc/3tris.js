

///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         GAME VARS
///
//
//




var GameButtonIsDown = false;
var GameMouseX = 0;
var GameMouseY = 0;
var GameX = 0;
var GameY = 0;
var GameZ = 0;
var GameRx = 0;
var GameRy = 0;
var GameRz = 0;
var GameXYStep = 1;
var GameRotStep = 90;
var GameEasyMode = false;
var GameLevel=1;
var GameTickTimer;
var GameScore=0;
var GameLines=0;

var GameShapeId=-1,NextShapeId=-1;
var GameShape;
var GameBorder=-4;
var GameCellsXY=5;
var GameBorderX=0;
var GameBorderY=0;
var GameLeft=0;
var GameTop=0;
var GameWidth=0;
var GameDepth=0;
var GameCellsZ=8;
var GameCellWidth=0;


var GAME_HALTED=true;		// also when paused
var GAME_IN_PLAY=false;		// from START to game over
var GAME_LOST=false;			// the last piece did not fit: it is shown before the start screen
var DROP_DOWN=false;

var SMALL_SCREEN=false;
var SLOW=false;
var DONT_MOVE_CAMERA=false;



// What other renderers need to know, besides the position and the grid
var GameRenderer=null;
var GamePieceCount=0;		// changes with each new piece
var GameRotations=[];		// rotations of the current piece: [axis,direction]
var GameClearedLayers=[];	// layers just completed, emptied by the renderer
var LastRotation=null;

var INNER_LINES=0;			// option: lines between the cubes of a piece, from 0 to 1
var SHOW_LANDING=true;		// option: where the piece would land

var Shapes=[

	[[-1,0,0],[0,0,0],[0,1,0],[1,0,0]], // T
	[[-1,0,0],[0,0,0],[1,1,0],[1,0,0]], // L
	[[-1,-1,0],[-1,0,0],[0,0,0],[0,1,0]], // N
 	[[-1,0,0],[0,0,0],[-1,1,0],[0,1,0]], // Square
	[[-1,0,0],[0,0,0],[1,0,0],[2,0,0]], // I
	[[-1,0,0],[0,0,0],[0,1,0],[0,1,-1]], // Left ThumbUp
	[[-1,0,0],[0,0,0],[0,1,0],[-1,0,-1]], // Right ThumbUp
	[[-1,0,0],[0,0,0],[0,1,0],[0,0,-1]] // Axes
	
];




///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         STATUS GRID
///
//
//




var GameGrid=[];

function BuildGrid(w,h) {
	GameGrid=[];
	for(var i=0;i<h+8;i++) {
		GameGrid[i]=[];
		for(var j=0;j<w;j++) {
			GameGrid[i][j]=[];
			for(var k=0;k<w;k++) {
				GameGrid[i][j][k]=0;
			}
		}
	}
}

function SetGrid(x,y,z,val) {
	if(x<0 || x>=GameCellsXY) return;
	if(y<0 || y>=GameCellsXY) return;
	if(z<0 || z>=GameCellsZ+6) return;
	GameGrid[z][x][y]=val;
}

function GetGrid(x,y,z) {
	if(x<0 || x>=GameCellsXY) return 99;
	if(y<0 || y>=GameCellsXY) return 99;
	if(z<0 || z>=GameCellsZ+6) return 99;
	
	return GameGrid[z][x][y];
}




function CleanGrid() {
var IsClean;
var CopyOffset=0;
	for(var i=0;i<GameCellsZ+5;i++) {
		var IsFull=true;
		for(var j=0;j<GameCellsXY;j++) {
			for(var k=0;k<GameCellsXY;k++) {
				if(GetGrid(j,k,i)==0) {
					IsFull=false;
				}
				if(CopyOffset>0) {
					SetGrid(j,k,i-CopyOffset,GetGrid(j,k,i));
				}
			}
		}
		if(IsFull) {
			if(CopyOffset==0) PlaySound("wall_sound");
			CopyOffset++;
			GameClearedLayers.push(i);
		}
	}
	if(CopyOffset>0) {
		IncLines(CopyOffset);
	}
}





///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         SHAPES
///
//
//


function UpdateNexCurrentStatus(Curr,Next) {
	document.getElementById("curr_img").src = "3d/3tris_"+Curr+".gif";
	document.getElementById("next_img").style.visibility="hidden";
	setTimeout(function() {
		var nxt=document.getElementById("next_img");
		nxt.style.visibility="visible";
		nxt.src = "3d/3tris_"+Next+".gif";
	},1000);
}

function UpdateScore(Pts) {
	document.getElementById("score_txt").innerHTML = Pts+"";
}

function UpdateLevel(Lev) {
	document.getElementById("level_txt").innerHTML = Lev+"";
}

function IncScore(Pts) {
	GameScore+=Pts;
	UpdateScore(GameScore);
}

function IncLines(n) {
	// A small prize for more layers together: nice, but not worth waiting for
	IncScore(n*25+(n-1)*10);
	GameLines+=n;
	if(GameLevel<GameLines/10 && GameLevel<10) UpdateLevel(++GameLevel);
}


function NewShapeId() {
	var RandShape;
	
	if(GameEasyMode) RandShape=Math.floor(5*Math.random());
	else RandShape=Math.floor(8*Math.random());
	
	return RandShape;
}

function NewShape() {
	
	if(NextShapeId==-1) NextShapeId=NewShapeId();
	
	GameShapeId=NextShapeId;
	NextShapeId=NewShapeId();
	
	UpdateNexCurrentStatus(GameShapeId,NextShapeId);

	GameShape=DupArray(Shapes[GameShapeId]);
	GamePieceCount++;
	GameRotations=[];
	GameX=Math.floor(GameCellsXY/2);
	GameY=Math.floor(GameCellsXY/2);
	GameZ=0;
	// No room at the mouth: it waits just outside, there may be a place on a side
	while(GameZ>-4 && !IsShapeFree(GameX,GameY,GameZ,GameShape)) GameZ--;
	// About to be stuck: at least there is all the time to see it
	if(!IsShapeFree(GameX,GameY,GameZ+1,GameShape)) GameTickTimer=getTimer();
}

// The piece stops here. False if it sticks out of the well: the game is over,
// unless it completes a layer. Below the first level it can stick out, as always
function LandShape() {
	var Lines=GameLines,Outside=false;
	for(var i=0;i<GameShape.length;i++) if(GameZ+GameShape[i][2]<0) Outside=true;
	FrezeShape(GameX,GameY,GameZ,GameShape);
	CleanGrid();
	if(GameZ>0 || !Outside || GameLines>Lines) return true;
	// Out of the grid again, to show it as a piece
	for(i=0;i<GameShape.length;i++) SetGrid(GameX+GameShape[i][0],GameY+GameShape[i][1],GameCellsZ-1-GameZ-GameShape[i][2],0);
	return false;
}

function DupArray(A) {
	var L=A.length;
	var O=[];
	for(var i=0;i<L;i++) O[i]=A[i];
	return O;
}


function MustGoDown() {
	if(GAME_HALTED) return false;

	if(KeyIsDown("space") || DROP_DOWN) {
		IncScore(2);
		return true;
	}
	var TicksToFall=(11-GameLevel)*250;
	if(TicksToFall<2) TicksToFall=2;
	var NewTimer=getTimer();
	
	if(NewTimer-GameTickTimer>TicksToFall) {
		GameTickTimer=NewTimer;
		return true;
	}
	return false;
}





///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         GAME SHELL AND EVENTS HOOKS
///
//
//

function ResetAll() {
	
	GameButtonIsDown = false;
	GameMouseX = 0;
	GameMouseY = 0;
	GameX = 0;
	GameY = 0;
	GameZ = 0;
	GameRx = 0;
	GameRy = 0;
	GameRz = 0;
	GameEasyMode = false;
	GameLevel=1;
	UpdateLevel(GameLevel);
	GameScore=0;
	UpdateScore(0);
	GameLines=0;

	GameShapeId=-1;
	NextShapeId=-1;

	GAME_HALTED=true;
	DROP_DOWN=false;
}


function GameInit() {
	ResetAll();
	GameTickTimer=getTimer();
	BuildGrid(GameCellsXY,GameCellsZ);
		
	NewShape();
	GAME_LOST=false;
	GAME_IN_PLAY=true;
	GAME_HALTED=false;

}


var CountFrames=0;




// Sizes for the classic engine and for the touches
function GameLayout() {
	GameBorder=19;		// room for the frame
	GameWidth=VIEW_SIZE-GameBorder*2;
	GameBorderX=(MaxW-GameWidth)/2;
	GameBorderY=(MaxH-GameWidth)/2;
	
	GameLeft=-Math.floor(GameCellsXY/2);
	GameTop=-Math.floor(GameCellsXY/2);
	
	GameCellWidth=GameWidth/GameCellsXY;
	GameXYStep=1;
}

// A step of the game. It does not draw: see classic.js and raytrace.js
function GameDrawFrame() {
	
	if(GAME_HALTED) return;


	GameLayout();

	if(!DONT_MOVE_CAMERA) {
		FieldRotationX+=((GameY+GameTop)/6.0-FieldRotationX)/32.0;
		FieldRotationY+=((GameX+GameLeft)/6.0-FieldRotationY)/32.0;
	}
	
	
	


/////////////
///////         PLAY
///
//
	
	
		
	if(MustGoDown()) {
		GameZ++;
		if(!IsShapeFree(GameX,GameY,GameZ,GameShape)) {
			GameZ--;
			IncScore(20);
			if(!LandShape()) {
				GameOver();
				PlaySoundUnique("bad_music_sound");
				// StopSound("main_loop_sound");
				return;
			}
			PlaySound("piece_sound");
			NewShape();
			ResetKey("space");
			DROP_DOWN=false;
		}
		
	}
	

	
	CountFrames++;
}

function DropDown() {
	if(GAME_HALTED) return;
	DROP_DOWN=true;
}

function GameResized() {
	GameLayout();
	if(GameRenderer) GameRenderer.wake();
}

function GameOver() {
	// alert("Game Over!");
	GAME_HALTED=true;
	GAME_IN_PLAY=false;
	GAME_LOST=true;
	ShowLastPiece();
	EndGame();
	MyScoreSaverSaveScore(GameScore);
}

function EndGame() {
}


// Where a rotated piece can slide when it does not fit, in order of preference
var Kicks=[[0,0],[1,0],[-1,0],[0,1],[0,-1],[2,0],[-2,0],[0,2],[0,-2]];

function CheckOrRevert(aShape) {
	if(GAME_HALTED) return;
	for(var i=0;i<Kicks.length;i++) {
		if(IsShapeFree(GameX+Kicks[i][0],GameY+Kicks[i][1],GameZ,aShape)) {
			GameShape=aShape;
			GameX+=Kicks[i][0];
			GameY+=Kicks[i][1];
			GameRotations.push(LastRotation);
			return;
		}
	}
}

// Depth where the piece would land if dropped now
function LandingZ() {
	var z=GameZ;
	while(IsShapeFree(GameX,GameY,z+1,GameShape)) z++;
	return z;
}

function MoveShape(dx,dy) {
	if(GAME_HALTED) return;

	if(!IsShapeFree(GameX+dx,GameY+dy,GameZ,GameShape)) {
		return;
	}
	GameX+=dx;
	GameY+=dy;
}

var GameKeyIsDown=[];

function KeyIsDown(k) {
	if(GAME_HALTED) return false;
	return (GameKeyIsDown[k]);
}

function ResetKey(k) {
	if(GAME_HALTED) return false;
	GameKeyIsDown[k]=false;
}

function GameKeyDown(k,ch) {
	if(GAME_HALTED) return;
	
	GameKeyIsDown[k]=true;

	switch(k) {
		case "left": MoveShape(-1,0); break;
		case "right": MoveShape(1,0); break;
		case "up": MoveShape(0,-1); break;
		case "down": MoveShape(0,1); break;
		case "S": CheckOrRevert(RotateX(DupArray(GameShape))); break;
		case "A": CheckOrRevert(RotateY(DupArray(GameShape))); break;
		case "D": CheckOrRevert(RotateZ(DupArray(GameShape))); break;
		case "space":
		break;
	}
}
function GameKeyUp(k) {
	GameKeyIsDown[k]=false;
	switch(k) {
		case "space": break; // Space is handled by KeyIsDown("space")
	}
}

function GameMouseAt(posx,posy) {
	if(GAME_HALTED) return;
	
	GameMouseX=posx;
	GameMouseY=posy;
}

function GameMouseDownAt(posx,posy) {
	if(GAME_HALTED) return;
	
	GameMouseX=posx;
	GameMouseY=posy;
	GameButtonIsDown=true;
}

function GameMouseUpAt(posx,posy) {
	if(GAME_HALTED) return;
	
	GameMouseX=posx;
	GameMouseY=posy;
	GameButtonIsDown=false;
}



