package com.timego.planner;

import static org.junit.Assert.assertEquals;
import com.timego.planner.WidgetCalendar.Day;
import com.timego.planner.WidgetCalendar.Month;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import org.junit.Test;

public class WidgetCalendarTest {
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
        assertEquals(Arrays.asList(start, start.plusDays(1), start.plusDays(14)),
            WidgetCalendar.dates(start, start.plusDays(1), "weekly", start, start.plusDays(14), completed::equals));
        assertEquals(Collections.singletonList(start.plusDays(1)),
            WidgetCalendar.dates(start, start.plusDays(1), "none", start.plusDays(1), start.plusDays(3), day -> false));
    }
}
