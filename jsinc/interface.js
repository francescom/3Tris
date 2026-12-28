///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         PAGE INTERFACE
///				Start screen, sounds, pause, touch gestures
//
//

SLOW=false;
DONT_MOVE_CAMERA=false;


function PlaySound(Nme) {
	var Snd = document.getElementById(Nme);
	if(!Snd) return;
	var Started = Snd.play();
	// The browser may refuse or interrupt a sound: the game goes on without it
	if(Started && Started["catch"]) Started["catch"](function() {});
}

function RestartSound(Nme) {
	var Snd = document.getElementById(Nme);
	if(Snd) Snd.currentTime=0;
	PlaySound(Nme);
}

// Browsers play sounds only after a click or a touch, and iOS wants that for each
// single sound: START plays them all muted, so that the game can use them later
function UnlockSound(Nme) {
	var Snd = document.getElementById(Nme);
	if(!Snd) return;
	function Ready() {
		Snd.pause();
		Snd.currentTime=0;
		Snd.muted=false;
	}
	Snd.muted=true;
	var Started = Snd.play();
	if(Started && Started.then) Started.then(Ready,function() { Snd.muted=false; });
	else Ready();
}

// If the browser refused the music (e.g. coming back from another app),
// try again at the next touch, click or key
function RetryMusic() {
	if(GAME_HALTED) return;
	var Snd = document.getElementById("main_loop_sound");
	if(Snd && Snd.paused) PlaySound("main_loop_sound");
}

document.addEventListener("touchend",RetryMusic);
document.addEventListener("click",RetryMusic);
document.addEventListener("keydown",RetryMusic);

var SoundsUnlocked=false;


///////         START SCREEN

function StartButton() {
	document.getElementById("interface").className="hidden";
	document.getElementById("startbutton").blur();
	GameKeyIsDown=[];
	GameInit();
	StopSound("bad_music_sound");
	if(!SoundsUnlocked) {
		SoundsUnlocked=true;
		UnlockSound("wall_sound");
		UnlockSound("piece_sound");
		UnlockSound("bad_music_sound");
	}
	globalSound="main_loop_sound";
	RestartSound("main_loop_sound");
}

function ResetIntfToStart() {
	document.getElementById("interface").className="";
}

function WriteScores(s,max) {
	document.getElementById("scoretext").innerHTML="Last score: "+Number(s)+"<br>High score: "+Number(max);
}

document.getElementById("startbutton").addEventListener("click",StartButton);


///////         PAUSE WHEN THE PAGE IS HIDDEN

var PausedByPage=false;

document.addEventListener("visibilitychange",function() {
	if(document.hidden) {
		if(GAME_HALTED) {
			StopSound("bad_music_sound");
			return;
		}
		PausedByPage=true;
		GAME_HALTED=true;
		StopSound("main_loop_sound");
	} else if(PausedByPage) {
		PausedByPage=false;
		GAME_HALTED=false;
		GameKeyIsDown=[];
		GameTickTimer=getTimer();
		PlaySound("main_loop_sound");
	}
});


///////         KEYBOARD: arrows and space must not scroll the page

document.addEventListener("keydown",function(e) {
	if(!GAME_HALTED && (e.keyCode==32 || (e.keyCode>=37 && e.keyCode<=40))) e.preventDefault();
});


///////         TOUCH: 1 finger moves, 2 fingers rotate, 3 fingers drop

var TouchFrom=null;
var TouchMaxFingers=0;

function SaveTouches(Touches) {
	TouchFrom=[];
	for(var i=0;i<Touches.length;i++) TouchFrom[i]={x:Touches[i].pageX,y:Touches[i].pageY};
}

function TouchStart(e) {
	if(GAME_HALTED) return;
	e.preventDefault();
	SaveTouches(e.touches);
	TouchMaxFingers=Math.max(TouchMaxFingers,e.touches.length);
	if(e.touches.length==3) DropDown();
}

function TouchEnd(e) {
	if(e.touches.length==0) TouchMaxFingers=0;
	if(GAME_HALTED) return;
	e.preventDefault();
	SaveTouches(e.touches);
}

function TouchMove(e) {
	if(GAME_HALTED) return;
	e.preventDefault();

	var T=e.touches;
	if(!TouchFrom || TouchFrom.length!=T.length) {
		SaveTouches(T);
		return;
	}
	// After a rotation or a drop, the last finger to leave must not move the piece
	if(T.length!=TouchMaxFingers) return;

	var Step=GameCellWidth*ViewScale/2;

	if(T.length==1) {
		var dx=T[0].pageX-TouchFrom[0].x;
		var dy=T[0].pageY-TouchFrom[0].y;
		if(Math.abs(dx)>Step) {
			MoveShape(dx>0?1:-1,0);
			TouchFrom[0].x=T[0].pageX;
			GameDrawFrame();
		} else if(Math.abs(dy)>Step) {
			MoveShape(0,dy>0?1:-1);
			TouchFrom[0].y=T[0].pageY;
			GameDrawFrame();
		}
	} else if(T.length==2) {
		var mx=(T[0].pageX-TouchFrom[0].x+T[1].pageX-TouchFrom[1].x)/2;
		var my=(T[0].pageY-TouchFrom[0].y+T[1].pageY-TouchFrom[1].y)/2;
		var Turn=Math.atan2(T[1].pageY-T[0].pageY,T[1].pageX-T[0].pageX)
			-Math.atan2(TouchFrom[1].y-TouchFrom[0].y,TouchFrom[1].x-TouchFrom[0].x);
		if(Turn>Math.PI) Turn-=2*Math.PI;
		if(Turn<-Math.PI) Turn+=2*Math.PI;
		Turn*=180/Math.PI;

		var Rotate=null;
		if(mx>Step) Rotate=_RotateY;
		else if(mx<-Step) Rotate=RotateY;
		else if(my>Step) Rotate=_RotateX;
		else if(my<-Step) Rotate=RotateX;
		else if(Turn>20) Rotate=_RotateZ;
		else if(Turn<-20) Rotate=RotateZ;

		if(Rotate) {
			CheckOrRevert(Rotate(DupArray(GameShape)));
			SaveTouches(T);
			GameDrawFrame();
		}
	}
}

// passive:false, or the browser ignores preventDefault() on the document
document.addEventListener("touchstart",TouchStart,{passive:false});
document.addEventListener("touchmove",TouchMove,{passive:false});
document.addEventListener("touchend",TouchEnd,{passive:false});
document.addEventListener("touchcancel",TouchEnd,{passive:false});
document.addEventListener("contextmenu",function(e) { if(!GAME_HALTED) e.preventDefault(); });


///////         GRAPHICS: "classic" is the original engine, "ray" is ray tracing in WebGL
///				The classic one is always there, also while the other loads or if it fails

var GRAPHICS_ID="graphics_3tris";
var GraphicsFiles={ray:"./raytrace.js"};
var GraphicsChoice="ray";
try { GraphicsChoice=localStorage.getItem(GRAPHICS_ID) || GraphicsChoice; } catch(err) { }
if(GraphicsChoice!="classic" && !GraphicsFiles[GraphicsChoice]) GraphicsChoice="ray";

function ShowGraphicsChoice(Loading) {
	var Box=document.getElementById("graphics");
	var Buttons=Box.getElementsByTagName("button");
	for(var i=0;i<Buttons.length;i++) {
		Buttons[i].className=(Buttons[i].getAttribute("data-graphics")==GraphicsChoice)?"on":"";
	}
	Box.className=Loading?"loading":"";
}

function UseRenderer(R) {
	if(GameRenderer && GameRenderer!=R) {
		GameRenderer.stop();
		GameRenderer.canvas.hidden=true;
	}
	GameRenderer=R;
	GameClearedLayers=[];
	document.getElementById("canvas").hidden=!!R;
	if(R) {
		R.canvas.hidden=false;
		R.start();
	}
	HAS_CHANGED=true;
}

function GraphicsNote(Txt) {
	document.getElementById("graphics_note").textContent=Txt;
}

function GraphicsFailed(err) {
	if(window.console) console.warn("3Tris: "+GraphicsChoice+" graphics not available, using the classic ones",err);
	if(err=="too slow") {
		GraphicsNote("Ray is too slow on this device: using Classic");
		try { localStorage.setItem(GRAPHICS_ID,"classic"); } catch(e) { }
	} else GraphicsNote("Ray is not available on this device");
	GraphicsChoice="classic";
	UseRenderer(null);
	ShowGraphicsChoice();
}

function SetGraphics(Name) {
	GraphicsChoice=Name;
	if(!GraphicsFiles[Name]) {
		UseRenderer(null);
		ShowGraphicsChoice();
		return;
	}
	ShowGraphicsChoice(true);
	import(GraphicsFiles[Name]).then(function(M) {
		if(GraphicsChoice!=Name) return;
		UseRenderer(M.getRenderer(GraphicsFailed));
		ShowGraphicsChoice();
	})["catch"](GraphicsFailed);
}

document.getElementById("graphics").addEventListener("click",function(e) {
	var Name=e.target.getAttribute("data-graphics");
	if(!Name) return;
	try { localStorage.setItem(GRAPHICS_ID,Name); } catch(err) { }
	GraphicsNote("");
	SetGraphics(Name);
});

SetGraphics(GraphicsChoice);
