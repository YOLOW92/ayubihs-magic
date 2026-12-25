/** 给渲染模块：霜先到哪儿。gn 几何法线、nw 带贴图的法线，两者差得多的地方就是砖缝、板缝、浅沟、棱边。返回要加到“这一点几时轮到”上的量，正数先白 */
export const FROST_AT = /* glsl */`
float frostAt(vec3 gn, vec3 nw, vec3 al){ float seam = smoothstep(.004, .07, 1. - dot(gn, nw)); return seam * mix(.75, .46, step(.6, gn.y)) + smoothstep(.5, .95, gn.y) * .05 - .16 - .10 * smoothstep(.25, .7, dot(al, vec3(.33))); }
`;
