package com.timego.planner;

import static org.junit.Assert.assertEquals;
import com.timego.planner.WidgetCalendar.Day;
import com.timego.planner.WidgetCalendar.Month;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import org.junit.Test;

public class WidgetCalendarTest {
    @Test
    public void fillsTheAvailableWeekHeightBeforeShowingOverflow() {
        assertEquals(0, WidgetCalendar.taskLineCapacity(147, 6, 22, 10));
        assertEquals(1, WidgetCalendar.taskLineCapacity(147, 4, 22, 10));
        int tall = WidgetCalendar.taskLineCapacity(338, 6, 22, 10);
        assertEquals(3, tall);
        assertEquals(3, WidgetCalendar.taskTitleCount(3, tall, false));
        assertEquals(3, WidgetCalendar.taskTitleCount(5, tall, true));
        assertEquals(2, WidgetCalendar.taskTitleCount(5, tall, false));
        assertEquals(0, WidgetCalendar.taskTitleCount(5, 0, true));
    }

    @Test
    public void monthLabelIncludesYearOnlyForADifferentYear() {
        assertEquals("12月", WidgetCalendar.monthLabel(new Month(2027, 12), 2027, false));
        assertEquals("1月", WidgetCalendar.monthLabel(new Month(2027, 1), 2027, true));
        assertEquals("2028年1月", WidgetCalendar.monthLabel(new Month(2028, 1), 2027, false));
        assertEquals("2026.12", WidgetCalendar.monthLabel(new Month(2026, 12), 2027, true));
    }

    @Test
    public void monthGridStartsOnMondayAndIncludesAdjacentDates() {
        List<Day> days = WidgetCalendar.grid(new Month(2027, 5));
        assertEquals(42, days.size());
        assertEquals(Day.of(2027, 4, 26), days.get(0));
        assertEquals(Day.of(2027, 6, 6), days.get(41));
        assertEquals(28, WidgetCalendar.grid(new Month(2027, 2)).size());
    }

    @Test
    public void completedOccurrencesDoNotCoverTheirMultiDaySpan() {
        Day start = Day.of(2027, 1, 1);
        Day completed = start.plusDays(7);
        Map<Day, Day> occurrences = WidgetCalendar.visibleOccurrences(start, start.plusDays(1), "weekly",
            start, start.plusDays(14), completed::equals, null);
        assertEquals(Arrays.asList(start, start.plusDays(1), start.plusDays(14)), new ArrayList<>(occurrences.keySet()));
        assertEquals(start, occurrences.get(start.plusDays(1)));
        assertEquals(start.plusDays(14), occurrences.get(start.plusDays(14)));
        assertEquals(Collections.singletonMap(start.plusDays(1), start),
            WidgetCalendar.visibleOccurrences(start, start.plusDays(1), "none",
                start.plusDays(1), start.plusDays(3), day -> false, null));
    }

    @Test
    public void overlappingSpansShowTheFirstOutstandingOccurrence() {
        Day start = Day.of(2027, 1, 1);
        Day displayed = start.plusDays(2);
        assertEquals(start, WidgetCalendar.visibleOccurrences(start, start.plusDays(2), "daily",
            displayed, displayed, day -> false, null).get(displayed));
        assertEquals(start.plusDays(1), WidgetCalendar.visibleOccurrences(start, start.plusDays(2), "daily",
            displayed, displayed, start::equals, null).get(displayed));
    }
}
