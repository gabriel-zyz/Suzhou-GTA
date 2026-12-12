import * as T from 'three';

// One linear HDR buffer with resolved depth, shared by the contact shadow and glare filters.
function target(depth = false) {
  return new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
    samples: depth ? 2 : 0,
    depthTexture: depth ? new T.DepthTexture(1, 1) : null,
  });
}

export class Optics {
  speed = 0;
  private color = target(true);
  private floor = target();
  private pane = target();
  private left = target();
  private direction = new T.Vector3();
  private paneFlip = new T.Matrix4().makeScale(1, 1, -1);
  private paneUniforms = {
    source: { value: this.pane.texture },
    leftSide: { value: this.left.texture },
    screen: { value: new T.Vector2() },
    plane: { value: 1.61 },
  };
  readonly windows = new T.ShaderMaterial({
    uniforms: this.paneUniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec3 point; varying vec2 paneUv;
    void main(){
      vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
      paneUv=uv;point=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;
    }`,
    fragmentShader: `varying vec3 point; varying vec2 paneUv; uniform sampler2D wear;
    uniform sampler2D source,leftSide;
    uniform vec2 screen;
    uniform float plane;
    void main(){
      vec2 uv=gl_FragCoord.xy/screen;
      float a=abs(normalize(cameraPosition-point).z);
      bool other=plane<1.5 && point.z<0.;
      float facing=1.-smoothstep(.055,.14,abs(point.z-(other?-1.41:plane)));
      float weight=.11+.53*pow(1.-a,3.);
      vec2 st=vec2(1.-uv.x,uv.y);
      vec3 r=other?textureLod(leftSide,st,.62).rgb:textureLod(source,st,.62).rgb;
      float dirt=texture2D(wear,paneUv).b;
      float alpha=.228+.044*dirt+weight*facing;
      r=mix(r,vec3(.19,.21,.22),.14*dirt*dirt);
      gl_FragColor=vec4((r*weight*facing+vec3(.004,.012,.013))/alpha,alpha);
    }`,
  });
  private mirror = new T.PerspectiveCamera();
  private flip = new T.Matrix4().makeScale(1, -1, 1);
  private right = new T.Matrix4().makeScale(-1, 1, 1);
  private size = new T.Vector2();
  private pass = new T.Scene();
  private ortho = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uniforms = {
    plaza: { value: null as T.Texture | null },
    portal: { value: new T.Vector4(0, 0, 0, 0) },
    aperture: { value: 1 },
    image: { value: this.color.texture },
    depthTex: { value: this.color.depthTexture },
    floorHeight: { value: 0 },
    reflection: { value: this.floor.texture },
    invProjection: { value: new T.Matrix4() },
    world: { value: new T.Matrix4() },
    pixel: { value: new T.Vector2() },
    exposureDisplacement: { value: new T.Vector4() },
  };
  opening(map?: T.Texture, door?: { x: number; z: number; dx: number; dz: number }, scale = 1) {
    this.uniforms.aperture.value = scale;
    this.uniforms.plaza.value = map ?? null;
    const v = this.uniforms.portal.value;
    if (door) v.set(door.x, door.z, door.dx, door.dz);
    else v.set(0, 0, 0, 0);
  }
  constructor() {
    const mat = new T.ShaderMaterial({
      uniforms: this.uniforms,
      depthWrite: false,
      depthTest: false,
      vertexShader: `varying vec2 vUv;
        void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader: `
      uniform sampler2D image,depthTex,reflection,plaza;
      uniform vec4 portal;
      uniform float aperture;
      uniform mat4 invProjection,world;
      uniform float floorHeight;
      uniform vec2 pixel;
      uniform vec4 exposureDisplacement;
      varying vec2 vUv;
      vec3 viewAt(vec2 uv) {
        vec4 p=invProjection*vec4(2.*uv-1.,texture2D(depthTex,uv).r*2.-1.,1.);
        return p.xyz/p.w;
      }
      float rand(vec2 p) {return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
      float ambient(vec3 p,vec3 n,float angle) {
        vec2 d=vec2(cos(angle),sin(angle));
        float radius=min(.072,.23/max(.4,-p.z));
        float sum=0.;
        for(int i=0;i<16;i++) {
          float r=(float(i)+.6)/16.;
          vec3 delta=viewAt(vUv+radius*d*vec2(pixel.x/pixel.y,1.)*r*r)-p;
          float l=length(delta);
          sum+=max(0.,dot(n,delta)-.001-l*.06)/(l+.001)*(1.-smoothstep(.025,.46,l));
          d=mat2(-.73737,.67549,-.67549,-.73737)*d;
        }
        return max(.26,1.-sum*.155);
      }
      void main(){
        vec3 p=viewAt(vUv);
        vec3 n=normalize(cross(dFdx(p),dFdy(p)));
        float grain=rand(gl_FragCoord.xy);
        vec3 wp=(world*vec4(p,1.)).xyz;
        vec3 c=texture2D(image,vUv).rgb;
        // Only integrate the moving scene beyond the windows during the exposure.
        // Reject taps that fall on the interior side of the door and window frames.
        if(abs(wp.z)>1.53 && dot(exposureDisplacement,exposureDisplacement)>.00001) {
          vec4 clip=vec4((vUv*2.-1.)*(-p.z),0.,-p.z)+exposureDisplacement;
          vec2 velocity=.5*(clip.xy/clip.w+1.)-vUv;
          float total=1.;
          for(int i=0;i<10;i++){
            vec2 q=vUv+velocity*((float(i)+grain)*.1-.5);
            vec3 other=(world*vec4(viewAt(q),1.)).xyz;
            float valid=step(1.53,abs(other.z));
            c+=textureLod(image,q,0.).rgb*valid;
            total+=valid;
          }
          c/=total;
        }
        float ao=ambient(p,n,grain*6.283);
        if(abs(wp.y-floorHeight)<.009 && abs((mat3(world)*n).y)>.94) {
          float platform=step(1.51,wp.z);
          float f=1.-abs(dot(normalize(p),n));
          vec2 q=vec2(1.-vUv.x,vUv.y);
          float blur=floorHeight>0.?2.02:mix(3.6,1.35,platform);
          vec3 refl=textureLod(reflection,q,blur).rgb;
          float amount=mix(.047,.082,platform)+.235*pow(f,4.);
          c=mix(c,refl,amount);
        }
        c*=ao;
        // Open stairs are an aperture in the pavement. In the upward view
        // an adjacent stair casing or the top of the next gallery must not
        // be silhouetted against the real street. Clip using the actual ray
        // intersection at finished ground, preserving the hero and rails.
        if(dot(portal.zw,portal.zw)>.5){
          vec3 eye=world[3].xyz;
          vec3 hit=wp;
          if(eye.y>12.&&wp.y<12.)
            hit=mix(eye,wp,(eye.y-12.)/(eye.y-wp.y));
          vec2 q=hit.xz-portal.xy;
          float u=abs(dot(q,vec2(portal.w,-portal.z)))/aperture;
          float d=-dot(q,portal.zw);
          float camD=dot(portal.xy-eye.xz,portal.zw);
          bool cutAway=u>1.72||d<3.18||(d>7.58&&camD<6.1);
          bool exposed=wp.y>=11.99||eye.y>12.04;
          if(exposed && cutAway && (u>1.83 || length(p)>4.42))c=texture2D(plaza,vUv).rgb;
        }
        vec3 glare=vec3(0.);
        for(int i=2;i<=6;i++){
          vec3 sampleColor=textureLod(image,vUv,float(i)).rgb;
          glare+=max(vec3(0.),sampleColor-.65)*.029;
        }
        c+=glare;
        c*=1.-.32*dot(vUv-.5,vUv-.5);
        // Compress highlights without clipping the edges of luminous ceiling panels.
        c=max(vec3(0.),c-.009);
        c=c*(2.15*c+.14)/(c*(2.14*c+1.02)+.34);
        gl_FragColor=vec4(c+vec3((grain-.5)*.008),1.);
        #include <colorspace_fragment>
      }`,
    });
    this.pass.add(new T.Mesh(new T.PlaneGeometry(2, 2), mat));
  }

  draw(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
    renderer.getDrawingBufferSize(this.size);
    const w = Math.min(1920, this.size.x),
      h = Math.round((w * this.size.y) / this.size.x);
    this.left.setSize(Math.round(w * 0.45), Math.round(h * 0.45));
    this.pane.setSize(Math.round(w * 0.55), Math.round(h * 0.55));
    this.color.setSize(w, h);
    this.floor.setSize(Math.round(w * 0.5), Math.round(h * 0.5));
    this.uniforms.pixel.value.set(1 / w, 1 / h);
    camera.updateMatrixWorld();
    this.uniforms.invProjection.value.copy(camera.projectionMatrixInverse);
    this.uniforms.world.value.copy(camera.matrixWorld);
    this.uniforms.exposureDisplacement.value
      .set(-this.speed / 95, 0, 0, 0)
      .applyMatrix4(camera.matrixWorldInverse)
      .applyMatrix4(camera.projectionMatrix);
    const m = this.mirror;
    m.matrixAutoUpdate = false;
    m.projectionMatrix.copy(camera.projectionMatrix);
    m.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    // Clip below the floor, including the rails and underframes, only on the mirrored pass.
    const previous = renderer.clippingPlanes,
      output = renderer.getRenderTarget();
    // The screen doors and the near car window are parallel to the Z plane.
    // Hide glass during its own reflection pass to avoid sampling a bound framebuffer.
    const z = camera.position.z;
    const floorHeight = 6 * Math.max(0, Math.min(3, Math.floor((camera.position.y + 1.2) / 6)));
    this.uniforms.floorHeight.value = floorHeight;
    this.flip.elements[13] = 2 * floorHeight;
    const facing = camera.getWorldDirection(this.direction).z;
    const plane = z > 1.51 ? 1.61 : 1.41;
    this.paneUniforms.screen.value.set(w, h);
    this.paneUniforms.plane.value = plane;
    const sign = Math.sign(z - plane);
    this.paneFlip.elements[14] = plane * 2;
    this.windows.visible = false;
    try {
      if (z < 16 && (z > 1.51 ? facing < 0.86 : facing > -0.86)) {
        renderer.clippingPlanes = [new T.Plane(new T.Vector3(0, 0, sign), -sign * plane - 0.09)];
        m.matrix.copy(this.paneFlip).multiply(camera.matrixWorld).multiply(this.right);
        m.matrixWorldNeedsUpdate = true;
        renderer.setRenderTarget(this.pane);
        renderer.render(scene, m);
      }
      if (z <= 1.51 && facing < 0.86) {
        this.paneFlip.elements[14] = -2.82;
        renderer.clippingPlanes = [new T.Plane(new T.Vector3(0, 0, 1), 1.32)];
        m.matrix.copy(this.paneFlip).multiply(camera.matrixWorld).multiply(this.right);
        m.matrixWorldNeedsUpdate = true;
        renderer.setRenderTarget(this.left);
        renderer.render(scene, m);
      }
      renderer.clippingPlanes = [new T.Plane(new T.Vector3(0, 1, 0), -floorHeight - 0.025)];
      m.matrix.copy(this.flip).multiply(camera.matrixWorld).multiply(this.right);
      m.matrixWorldNeedsUpdate = true;
      renderer.setRenderTarget(this.floor);
      renderer.render(scene, m);
    } finally {
      this.windows.visible = true;
      renderer.clippingPlanes = previous;
      renderer.setRenderTarget(output);
    }
    renderer.shadowMap.needsUpdate = true;
    renderer.setRenderTarget(this.color);
    renderer.render(scene, camera);
    renderer.setRenderTarget(output);
    renderer.render(this.pass, this.ortho);
  }
}
