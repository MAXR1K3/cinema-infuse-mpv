//!PARAM cf0x
//!TYPE DYNAMIC float
0.0

//!PARAM cf0y
//!TYPE DYNAMIC float
0.0

//!PARAM cf0w
//!TYPE DYNAMIC float
0.0

//!PARAM cf0h
//!TYPE DYNAMIC float
0.0

//!PARAM cf0r
//!TYPE DYNAMIC float
0.0

//!PARAM cf1x
//!TYPE DYNAMIC float
0.0

//!PARAM cf1y
//!TYPE DYNAMIC float
0.0

//!PARAM cf1w
//!TYPE DYNAMIC float
0.0

//!PARAM cf1h
//!TYPE DYNAMIC float
0.0

//!PARAM cf1r
//!TYPE DYNAMIC float
0.0

//!PARAM cf2x
//!TYPE DYNAMIC float
0.0

//!PARAM cf2y
//!TYPE DYNAMIC float
0.0

//!PARAM cf2w
//!TYPE DYNAMIC float
0.0

//!PARAM cf2h
//!TYPE DYNAMIC float
0.0

//!PARAM cf2r
//!TYPE DYNAMIC float
0.0

//!HOOK SCALED
//!BIND HOOKED
//!SAVE CINEMALOW
//!WIDTH HOOKED.w 5 /
//!HEIGHT HOOKED.h 5 /
//!DESC Cinema glass | downsample
vec4 hook() {
    vec2 d = HOOKED_pt * 1.35;
    return (HOOKED_tex(HOOKED_pos + d) + HOOKED_tex(HOOKED_pos - d)
          + HOOKED_tex(HOOKED_pos + vec2(d.x, -d.y))
          + HOOKED_tex(HOOKED_pos - vec2(d.x, -d.y))) * 0.25;
}

//!HOOK SCALED
//!BIND CINEMALOW
//!SAVE CINEMASOFT
//!WIDTH CINEMALOW.w
//!HEIGHT CINEMALOW.h
//!DESC Cinema glass | low resolution Gaussian
vec4 hook() {
    vec4 c=vec4(0.0);
    for (int i=-1; i<=1; ++i)
        for (int j=-1; j<=1; ++j)
            c+=CINEMALOW_tex(CINEMALOW_pos+vec2(i,j)*CINEMALOW_pt*1.35)
              *(i==0 ? .50:.25)*(j==0 ? .50:.25);
    return c;
}

//!HOOK SCALED
//!BIND HOOKED
//!BIND CINEMASOFT
//!DESC Cinema glass | rounded masks
float cinema_mask(vec2 xy,vec2 origin,vec2 halfsize,float r) {
    vec2 q=abs(xy-origin)-halfsize+r;
    return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;
}
vec4 hook() {
    vec2 p=HOOKED_pos*HOOKED_size;
    vec4 px=HOOKED_tex(HOOKED_pos);
    float d=cinema_mask(p,vec2(cf0x,cf0y),vec2(cf0w,cf0h),cf0r);
    d=min(d,cinema_mask(p,vec2(cf1x,cf1y),vec2(cf1w,cf1h),cf1r));
    d=min(d,cinema_mask(p,vec2(cf2x,cf2y),vec2(cf2w,cf2h),cf2r));
    if (d>=-0.5) return px;
    vec2 offset=CINEMASOFT_pt*1.17;
    vec3 smooth_px=(CINEMASOFT_tex(CINEMASOFT_pos+offset).rgb+
                    CINEMASOFT_tex(CINEMASOFT_pos-offset).rgb+
                    CINEMASOFT_tex(CINEMASOFT_pos+vec2(offset.x,-offset.y)).rgb+
                    CINEMASOFT_tex(CINEMASOFT_pos-vec2(offset.x,-offset.y)).rgb)*.25;
    return vec4(mix(px.rgb,smooth_px,1.0-smoothstep(-3.0,-0.5,d)),px.a);
}
