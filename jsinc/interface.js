///////////////////////////////////////////////////////////
//////////////////////////////
/////////////
///////         PAGE INTERFACE
///				Options, sounds, start screen, menu, touch gestures, graphics.
///				Written for old browsers too: only raytrace.js needs a recent one
//
//

SLOW=false;
DONT_MOVE_CAMERA=false;

function El(Id) { return document.getElementById(Id); }


///////         OPTIONS, remembered by the browser

var Options={music:"on",effects:"on",landing:"on",inner:"0",graphics:"ray",fullscreen:"on"};

function ApplyOptions() {
	SHOW_LANDING=(Options.landing=="on");
	INNER_LINES=Math.max(0,Math.min(100,Number(Options.inner) || 0))/100;
}

function LoadOptions() {
	for(var k in Options) try {
		var v=localStorage.getItem(k+"_3tris");
		if(v) Options[k]=v;
	} catch(err) { }
	if(Options.graphics!="classic") Options.graphics="ray";
	ApplyOptions();
}

function SetOption(k,v) {
	Options[k]=v;
	try { localStorage.setItem(k+"_3tris",v); } catch(err) { }
	ApplyOptions();
}

LoadOptions();


///////         SOUNDS

function IsMusic(Nme) { return Nme=="main_loop_sound" || Nme=="bad_music_sound"; }

function PlaySound(Nme) {
	var Snd = document.getElementById(Nme);
	if(!Snd || !Snd.play) return;
	if(Options[IsMusic(Nme)?"music":"effects"]!="on") return;
	var Started = Snd.play();
	// The browser may refuse or interrupt a sound: the game goes on without it
	if(Started && Started["catch"]) Started["catch"](function() {});
}

function RestartSound(Nme) {
	var Snd = document.getElementById(Nme);
	try { Snd.currentTime=0; } catch(err) { }	// not loaded yet, on old browsers
	PlaySound(Nme);
}

// Browsers play sounds only after a click or a touch, and iOS wants that for each
// single sound: START plays them all muted, so that the game can use them later
function UnlockSound(Nme) {
	var Snd = document.getElementById(Nme);
	if(!Snd || !Snd.play) return;
	function Ready() {
		Snd.pause();
		try { Snd.currentTime=0; } catch(err) { }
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


///////         FULL SCREEN: only from a touch, a click or a key, as browsers want

var Page=document.documentElement;
var RequestFull=Page.requestFullscreen || Page.webkitRequestFullscreen || Page.mozRequestFullScreen;
var ExitFull=document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen;

function IsFull() {
	return !!(document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement);
}

function CanBeFull() {
	// Not on iPhone, and not needed when opened from the Home screen
	return !!RequestFull && !!ExitFull && !navigator.standalone && document.fullscreenEnabled!==false;
}

function GoFull() {
	if(!CanBeFull() || IsFull() || Options.fullscreen!="on") return;
	try {
		var Done=RequestFull.call(Page,{navigationUI:"hide"});
		if(Done && Done["catch"]) Done["catch"](function() {});
	} catch(err) { }
}

function LeaveFull() {
	if(!IsFull()) return;
	try {
		var Done=ExitFull.call(document);
		if(Done && Done["catch"]) Done["catch"](function() {});
	} catch(err) { }
}

// Left with Esc or with the back gesture: it is also a pause
function FullChanged() {
	if(!IsFull() && GAME_IN_PLAY) OpenMenu();
}
document.addEventListener("fullscreenchange",FullChanged,false);
document.addEventListener("webkitfullscreenchange",FullChanged,false);

if(!CanBeFull()) El("fullscreen_option").style.display="none";


///////         START SCREEN

function StartButton() {
	// Restarted from the menu: the score of the interrupted game counts
	if(GAME_IN_PLAY && GameScore>0) MyScoreSaverSaveScore(GameScore);
	ShowMenu(false);
	El("interface").className="hidden";
	El("startbutton").blur();
	GameKeyIsDown=[];
	clearTimeout(LastPieceTimer);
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
	GoFull();
}

// Game over: a moment to see the piece that did not fit
var LastPieceTimer=null;
function ShowLastPiece() {
	if(GameRenderer) GameRenderer.wake();
	clearTimeout(LastPieceTimer);
	LastPieceTimer=setTimeout(ResetIntfToStart,2000);
}

function ResetIntfToStart() {
	El("interface").className="";
}

function WriteScores(s,max) {
	El("scoretext").innerHTML="Last score: "+Number(s)+"<br>High score: "+Number(max);
}

El("startbutton").addEventListener("click",StartButton,false);


///////         MENU: during a game it is also the pause

var MenuIsOpen=false;
var TimeToFall=0;

function ShowMenu(Show) {
	MenuIsOpen=Show;
	El("menu").className=Show?"":"hidden";
	if(!Show) return;
	El("menu_title").innerHTML=GAME_IN_PLAY?"Paused":"Menu";
	El("menu_close").innerHTML=GAME_IN_PLAY?"RESUME":"CLOSE";
	El("menu_restart").style.display=GAME_IN_PLAY?"":"none";
	ShowOptions();
}

function OpenMenu() {
	if(MenuIsOpen) return;
	if(GAME_IN_PLAY) {
		GAME_HALTED=true;
		// The piece must not gain time to fall by pausing
		TimeToFall=getTimer()-GameTickTimer;
	}
	StopSound("main_loop_sound");
	StopSound("bad_music_sound");
	ShowMenu(true);
}

function CloseMenu() {
	if(!MenuIsOpen) return;
	ShowMenu(false);
	El("menu_close").blur();
	if(!GAME_IN_PLAY) return;
	GameKeyIsDown=[];
	TouchFrom=null;
	GameTickTimer=getTimer()-TimeToFall;
	GAME_HALTED=false;
	PlaySound("main_loop_sound");
	GoFull();
}

function ShowOptions() {
	El("inner").value=Options.inner;
	var Buttons=El("menu").getElementsByTagName("button");
	for(var i=0;i<Buttons.length;i++) {
		var k=Buttons[i].getAttribute("data-option"),v=Buttons[i].getAttribute("data-value");
		if(k) Buttons[i].className=(Options[k]==v)?"on":"";
	}
}

El("burger").addEventListener("click",function() {
	this.blur();
	if(MenuIsOpen) CloseMenu();
	else OpenMenu();
},false);
El("menu_close").addEventListener("click",CloseMenu,false);
El("menu_restart").addEventListener("click",StartButton,false);
El("menu").addEventListener("click",function(e) {
	var k=e.target.getAttribute("data-option");
	if(!k) return;
	SetOption(k,e.target.getAttribute("data-value"));
	if(k=="fullscreen") {
		if(Options.fullscreen=="on") GoFull();
		else LeaveFull();
	}
	if(k=="graphics") {
		GraphicsNote("");
		SetGraphics();
	}
	ShowOptions();
	if(GameRenderer) GameRenderer.wake();
},false);

// The slider: the panel steps aside while it moves, to show the piece
var PeekTimer=null;
function InnerMoved() {
	SetOption("inner",El("inner").value);
	if(GameRenderer) GameRenderer.wake();
	if(!GAME_IN_PLAY) return;
	El("menu").className="peek";
	clearTimeout(PeekTimer);
	PeekTimer=setTimeout(function() { if(MenuIsOpen) El("menu").className=""; },1000);
}
El("inner").addEventListener("input",InnerMoved,false);
El("inner").addEventListener("change",InnerMoved,false);

// Leaving the page pauses the game. RESUME is a touch, so the music can start again
function PageLeft() {
	StopSound("bad_music_sound");
	if(GAME_IN_PLAY) OpenMenu();
}
document.addEventListener("visibilitychange",function() { if(document.hidden) PageLeft(); },false);
window.addEventListener("pagehide",PageLeft,false);


///////         KEYBOARD: arrows and space must not scroll the page

document.addEventListener("keydown",function(e) {
	if(e.keyCode==27) {
		if(MenuIsOpen) CloseMenu();
		else OpenMenu();
	}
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
	if(GAME_HALTED || e.target==El("burger")) return;
	e.preventDefault();
	SaveTouches(e.touches);
	TouchMaxFingers=Math.max(TouchMaxFingers,e.touches.length);
	if(e.touches.length==3) DropDown();
}

function TouchEnd(e) {
	if(e.touches.length==0) TouchMaxFingers=0;
	if(GAME_HALTED || e.target==El("burger")) return;
	e.preventDefault();
	SaveTouches(e.touches);
}

function TouchMove(e) {
	if(GAME_HALTED || e.target==El("burger")) return;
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
		} else if(Math.abs(dy)>Step) {
			MoveShape(0,dy>0?1:-1);
			TouchFrom[0].y=T[0].pageY;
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
		}
	}
}

// passive:false, or the browser ignores preventDefault() on the document
document.addEventListener("touchstart",TouchStart,{passive:false});
document.addEventListener("touchmove",TouchMove,{passive:false});
document.addEventListener("touchend",TouchEnd,{passive:false});
document.addEventListener("touchcancel",TouchEnd,{passive:false});
document.addEventListener("contextmenu",function(e) { if(!GAME_HALTED) e.preventDefault(); });


// Show only the help that is useful here
(function() {
	var Touch=("ontouchstart" in window) || navigator.maxTouchPoints>0;
	var Mouse=!Touch || (window.matchMedia && matchMedia("(any-pointer: fine)").matches);
	document.body.className=(Touch?"touch ":"")+(Mouse?"keys":"");
})();


///////         GRAPHICS: "classic" is the original engine, "ray" is ray tracing in WebGL
///				The classic one is always there, also while the other loads or if it fails

function UseRenderer(R) {
	if(GameRenderer && GameRenderer!=R) {
		GameRenderer.stop();
		GameRenderer.canvas.style.display="none";
	}
	GameRenderer=R;
	R.canvas.style.display="block";
	R.start();
}

// The first time Ray can need some seconds: the game waits for it
function GraphicsLoading(Loading) {
	El("startbutton").disabled=Loading;
	El("startbutton").innerHTML=Loading?"LOADING...":"START";
}

function GraphicsNote(Txt) {
	El("graphics_note").innerHTML=Txt;
}

function GraphicsFailed(err) {
	GraphicsLoading(false);
	if(err=="too slow") {
		GraphicsNote("Ray is too slow on this device: using Classic");
		SetOption("graphics","classic");
	} else {
		// Not saved: it may work next time
		GraphicsNote("Ray is not available on this device");
		Options.graphics="classic";
		if(window.console && console.warn) console.warn("3Tris: ray graphics not available",err);
	}
	UseRenderer(Classic);
	ShowOptions();
}

function SetGraphics() {
	if(Options.graphics=="classic") {
		GraphicsLoading(false);
		UseRenderer(Classic);
		return;
	}
	try {
		if(!window.WebGL2RenderingContext) throw "no WebGL 2";
		var Link=document.createElement("a");
		Link.href="jsinc/raytrace.js";
		// Old browsers cannot even read the word import: so it is hidden in a string
		GraphicsLoading(true);
		new Function("url","return import(url)")(Link.href).then(function(M) {
			return M.getRenderer(GraphicsFailed);
		}).then(function(R) {
			if(Options.graphics!="ray") return;
			GraphicsLoading(false);
			UseRenderer(R);
		}).then(null,GraphicsFailed);
	} catch(err) {
		GraphicsFailed(err);
	}
}

UseRenderer(Classic);
SetGraphics();
