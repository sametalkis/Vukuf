import { describe, expect, it } from 'vitest';
import { trackedSeconds } from '../src/utils/trackedTime';
import { splitRecordByDays } from '../src/utils/time';

const interval = (startTime: string, endTime: string, recordTypeId = 'a') => ({
    startTime, endTime, recordTypeId,
});

describe('daily tracked time', () => {
    it('counts parallel chains once, including midnight crossings and the short gap', () => {
        // Local wall times, with adjacent intervals in each chain coalesced.
        const records = [
            interval('2026-12-18T23:42:49.851', '2026-12-19T13:10:12.894'),
            interval('2026-12-19T13:10:17.655', '2026-12-19T13:49:17.778'),
            interval('2026-12-19T13:49:14.592', '2026-12-19T20:51:52.976'),
            interval('2026-12-19T13:54:20.824', '2026-12-19T18:49:37.025', 'b'),
            interval('2026-12-19T20:51:52.976', '2026-12-20T23:23:45.085'),
            interval('2026-12-19T20:51:52.976', '2026-12-20T09:06:01.992', 'b'),
        ];
        const day = records.flatMap(r => splitRecordByDays(r))
            .filter(r => new Date(r.startTime).getDate() === 19);
        expect(trackedSeconds(day)).toBe(86395);
    });

    it('handles unsorted, duplicate, contained, adjacent and partial intervals without changing rows', () => {
        const hours = (a: number, b: number, type = 'a') =>
            interval(new Date(a * 3600000).toISOString(), new Date(b * 3600000).toISOString(), type);
        const rows = Object.freeze([hours(4, 6), hours(1, 5), hours(2, 3), hours(1, 5),
            hours(6, 7), hours(8, 9), hours(0, 12, 'untracked'), hours(12, 11)]);
        expect(trackedSeconds(rows)).toBe(7 * 3600);
        expect(trackedSeconds([])).toBe(0);
    });
});
