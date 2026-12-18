// pollyfill ES5 dependency
Object.defineProperties(Object.prototype,{apply:{value:function(fn,args){if(typeof this==="object"&&"length"in this){return Function.prototype.apply.call(this,fn,args)}},enumerable:false,configurable:true,writable:true},concat:{value:function(){if(typeof this==="object"&&"length"in this){return Array.prototype.concat.apply(this,arguments)}return[]},enumerable:false,configurable:true,writable:true},every:{value:function(cb,_this){if(typeof this==="object"&&"length"in this){return Array.prototype.every.call(this,cb,_this)}return false},enumerable:false,configurable:true,writable:true},indexOf:{value:function(search,fromIndex){if(typeof this==="object"&&"length"in this){return Array.prototype.indexOf.call(this,search,fromIndex)}return -1},enumerable:false,configurable:true,writable:true},filter:{value:function(cb,_this){if(typeof this==="object"&&"length"in this){return Array.prototype.filter.call(this,cb,_this)}return[]},enumerable:false,configurable:true,writable:true},forEach:{value:function(cb,_this){if(typeof this==="object"&&"length"in this){return Array.prototype.forEach.call(this,cb,_this)}},enumerable:false,configurable:true,writable:true},join:{value:function(separator){if(typeof this==="object"&&"length"in this){return Array.prototype.join.call(this,separator)}return ""},enumerable:false,configurable:true,writable:true},lastIndexOf:{value:function(search,fromIndex){if(typeof this==="object"&&"length"in this){return Array.prototype.lastIndexOf.call(this,search,fromIndex)}return -1},enumerable:false,configurable:true,writable:true},map:{value:function(cb,_this){if(typeof this==="object"&&"length"in this){const mapped=[];for(let i in this){mapped.push(cb.call(_this, this[i], Number(i)))}return mapped}},enumerable:false,configurable:true,writable:true},push:{value:function(){if(typeof this==="object"&&"length"in this){return Array.prototype.push.apply(this,arguments)}return 0},enumerable:false,configurable:true,writable:true},pop:{value:function(){if(typeof this==="object"&&"length"in this){return Array.prototype.pop.apply(this)}return undefined},enumerable:false,configurable:true,writable:true},reduce:{value:function(cb,startValue){if(typeof this==="object"&&"length"in this){return Array.prototype.reduce.call(this,cb,startValue)}throw new TypeError("Cannot call reduce on a non-array object")},enumerable:false,configurable:true,writable:true},some:{value:function(cb,_this){if(typeof this==="object"&&"length"in this){return Array.prototype.some.call(this,cb,_this)}return false},enumerable:false,configurable:true,writable:true},shift:{value:function(){if(typeof this==="object"&&"length"in this){return Array.prototype.shift.call(this)}return undefined},enumerable:false,configurable:true,writable:true},splice:{value:function(start,amount,...items){if(typeof this==="object"&&"length"in this){return Array.prototype.splice.call(this,start,amount,...items)}return[]},enumerable:false,configurable:true,writable:true},unshift:{value:function(){if(typeof this==="object"&&"length"in this){return Array.prototype.unshift.apply(this,arguments)}return 0},enumerable:false,configurable:true,writable:true},reverse:{value:function(){if(typeof this==="object"&&"length"in this){return Array.prototype.reverse.call(this)}return this},enumerable:false,configurable:true,writable:true},slice:{value:function(){if(typeof this==="object"&&"length"in this){return Array.prototype.slice.apply(this,arguments)}},enumerable:false,configurable:true,writable:true},sort:{value:function(cb){if(typeof this==="object"&&"length"in this){return Array.prototype.sort.call(this,cb)}return this},enumerable:false,configurable:true,writable:true}});

var p5Inst = new p5(null, 'sketch');
// add p5Inst enties override
for(entry of["_fillSet","_doFill","_doStroke","_strokeSet","focused","_targetFrameRate","windowWidth","windowHeight","_curElement","canvas","width","height","_textLeading","_textSize","_textStyle","_textAscent","_textDescent","imageData","pixels","pAccelerationX","pAccelerationY","pAccelerationZ","pRotationX","pRotationY","pRotationZ","rotationX","rotationY","rotationZ","deviceOrientation","turnAxis","isKeyPressed","keyIsPressed","keyCode","key","_lastKeyCodeTyped","mouseX","mouseY","winMouseX","winMouseY","_hasMouseInteracted","pmouseX","pmouseY","pwinMouseX","pwinMouseY","mouseButton","isMousePressed","mouseIsPressed","touches","touchX","touchY","winTouchX","winTouchY","_hasTouchInteracted","ptouchX","ptouchY","pwinTouchX","pwinTouchY","touchIsDown","_textFont","tex","isTexture"]){(function setRegistry(entry,tpoint){Object.defineProperty(window,entry,{set:function(e){if(p5Inst[entry+"_modify"]!=="_EXCEPTION_: _OVERWRITTEN_"){setTimeout(()=>{if(p5Inst[entry]!==window[entry]){p5Inst[entry+"_modify"]="_EXCEPTION_: _OVERWRITTEN_"}},1)}return tpoint=e},get:function(){return tpoint},enumerable:true,configurable:true})})(entry,p5Inst[entry])}

window.preload = async function () {
  p5Inst._startTime=Date.now();p5Inst.frameCount=0;
  initMobileControls(p5Inst)

  // scaler
  ;(function(){const element=document.getElementById("sketch");function rescale(){element.style["transform"]="scale("+(Math.min(window.innerWidth,window.innerHeight)/400)+")"}rescale();window.onresize=rescale;element.style["transform-origin"]="top left"})();;

  var animations = window._ANIMATION_DATA_ || {};

  p5Inst._predefinedSpriteAnimations = {};
  p5Inst._pauseSpriteAnimationsByDefault = false;
  Object.keys(animations).forEach(function (name) {
    var compactProps = animations[name];
    var props = {
      name: name,
      frameSize: compactProps.frameSize,
      frameCount: compactProps.frameCount,
      looping: compactProps.looping,
      frameDelay: compactProps.delay,
      rootRelativePath: 'animations/' + name + '.png'
    };
    var image = loadImage(props.rootRelativePath, function () {
      var spriteSheet = loadSpriteSheet(
        image,
        props.frameSize.x,
        props.frameSize.y,
        props.frameCount
      );
      p5Inst._predefinedSpriteAnimations[props.name] = loadAnimation(spriteSheet);
      p5Inst._predefinedSpriteAnimations[props.name].looping = props.looping;
      p5Inst._predefinedSpriteAnimations[props.name].frameDelay = props.frameDelay;
    });
  });

  function wrappedExportedCode(stage) {
    if (stage === 'preload') {
      if (setup !== window.setup) {
        window.setup = setup;
      } else {
        return;
      }
    }
    (async function() {
      var storage = new WatermelonKatanaStorage();
      var makeCallback = function(fn,thisArg) {
        const expectedArgs = fn.length;
        return function(...args) {
          let onSuccess = () => {};
          let onError = () => {};
          const extraArgs = args.slice(expectedArgs);
          const fnArgs = args.slice(0, expectedArgs);
          if (typeof extraArgs[0] === 'function') {
            onSuccess = extraArgs[0];
          }
          if (typeof extraArgs[1] === 'function') {
            onError = extraArgs[1];
          }
          var promise = fn.apply(thisArg, fnArgs);
          promise.then(onSuccess).catch(onError);
          return promise;
        };
      };
      Object.getOwnPropertyNames(Object.getPrototypeOf(storage)).slice(6).forEach(v=>__storage__[v]=makeCallback(storage[v],storage));
      var code;
      var libraryList = Array.isArray(window._LIBRARY_LIST_) ? window._LIBRARY_LIST_ : [];
      var libraryCode = {};
      await Promise.all([
        (async function() {
          var userId = await WatermelonKatanaStorage.getUserId();
          window.getUserId = function() {
            return userId;
          }
        })(),
        fetch("code.js").then(function(response) {
          if (!response.ok) {
            throw new Error("Unable to load the project source: code.js (HTTP " + response.status + ")");
          }
          return response.text();
        }).then(function(source) {
          code = source;
        })
      ].concat(libraryList.map(function(libraryPath) {
        if (typeof libraryPath !== "string" || !libraryPath) {
          throw new Error("The project library manifest contains an invalid path.");
        }
        return fetch(libraryPath).then(function(response) {
          if (!response.ok) {
            throw new Error("Unable to load project library " + libraryPath + " (HTTP " + response.status + ")");
          }
          return response.text();
        }).then(function(source) {
          libraryCode[libraryPath] = source;
        });
      })));
      const oldPreload = window.preload;
      const oldSetup = window.setup;
      for (var i = 0; i < libraryList.length; i++) {
        var libraryPath = libraryList[i];
        if (!Object.prototype.hasOwnProperty.call(libraryCode, libraryPath)) {
          throw new Error("The project library was not loaded: " + libraryPath);
        }
        let libraryScript = document.createElement("script");
        libraryScript.textContent = libraryCode[libraryPath];
        document.head.appendChild(libraryScript);
      }
      let script = document.createElement("script");
      script.textContent = code;
      document.head.appendChild(script);
      try { window.draw = draw; } catch (e) {}
      if (preload !== oldPreload) { preload(); }
      if (setup !== oldSetup) { setup(); }
    })();
  }
  window.wrappedExportedCode = wrappedExportedCode;
  wrappedExportedCode('preload');
};

window.setup = function () {
  window.wrappedExportedCode('setup');
};
