type Lens = { destroy(): void; setTint?(tint: string): void };
declare function liquidGL(options: {
    target: string; snapshot: string; resolution: number; engine: 'auto';
    zIndex: number; refraction: number; aberration: number; bevelDepth: number;
    bevelWidth: number; frost: number; shadow: boolean; specular: boolean;
    reveal: 'none'; interaction: 'none'; tint: string;
}): Lens | Lens[] | undefined;
export default liquidGL;
