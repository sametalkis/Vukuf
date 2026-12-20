// Input is already split into local-day chunks. Keep activity rows untouched
// and count only the portion of each interval not covered by earlier ones.
export function trackedSeconds(records: readonly {
    startTime: string;
    endTime: string;
    recordTypeId: string;
}[]): number {
    const ranges = records
        .filter(r => r.recordTypeId !== 'untracked')
        .map(r => ({ start: Date.parse(r.startTime), end: Date.parse(r.endTime) }))
        .filter(r => r.end > r.start)
        .sort((a, b) => a.start - b.start);

    let coveredUntil = -Infinity;
    let milliseconds = 0;
    for (const { start, end } of ranges) {
        if (end <= coveredUntil) continue;
        milliseconds += end - Math.max(start, coveredUntil);
        coveredUntil = end;
    }
    return Math.round(milliseconds / 1000);
}
