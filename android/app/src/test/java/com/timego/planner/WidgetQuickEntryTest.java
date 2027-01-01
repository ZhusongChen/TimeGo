package com.timego.planner;

import static org.junit.Assert.assertEquals;
import com.timego.planner.WidgetCalendar.Day;
import com.timego.planner.WidgetQuickEntry.Entry;
import java.io.IOException;
import java.util.List;
import java.util.stream.Collectors;
import org.junit.Test;

public class WidgetQuickEntryTest {
    private final Day today = Day.of(2027, 1, 1);
    private final Day selected = Day.of(2027, 2, 3);

    @Test
    public void recognizesRelativeAndExplicitDatesWithTimes() {
        check("明天下午三点开会", "开会", "2027-01-02", "15:00");
        check("2028年2月29日 09:30 交稿", "交稿", "2028-02-29", "09:30");
        check("二〇二八年二月二十九日晚上八点半复盘", "复盘", "2028-02-29", "20:30");
        check("2027/03/08 下午３：０５交稿", "交稿", "2027-03-08", "15:05");
        check("下周一明细核对", "明细核对", "2027-01-04", "");
    }

    @Test
    public void keepsSelectedDateWhenInputOmitsIt() {
        check("15:30 与客户通话", "与客户通话", "2027-02-03", "15:30");
        check("整理三点建议", "整理三点建议", "2027-02-03", "");
    }

    @Test(expected = WidgetQuickEntry.InvalidDate.class)
    public void rejectsImpossibleDates() {
        WidgetQuickEntry.parse("2027年2月29日开会", today, selected, null);
    }

    @Test(expected = WidgetQuickEntry.InvalidTime.class)
    public void rejectsImpossibleTimes() {
        WidgetQuickEntry.parse("明天下午3:65开会", today, selected, null);
    }

    @Test
    public void recognizesAnAnnualLunarBirthdayWithATime() throws IOException {
        Entry entry = WidgetQuickEntry.parse("每年农历六月初六是我的生日 下午三点", today, selected, LunarCalendarTest.readCalendar());
        assertEquals("我的生日", entry.title);
        assertEquals("2027-07-09", entry.day.toString());
        assertEquals("15:00", entry.time);
        assertEquals("lunar-yearly", entry.repeat);
    }

    @Test
    public void recognizesAnImplicitLunarBirthdayAndRetainsHighlightOffsets() throws IOException {
        String input = "  每年六月初六czs生日 下午三点";
        Entry entry = WidgetQuickEntry.parse(input, today, selected, LunarCalendarTest.readCalendar());
        assertEquals("czs生日", entry.title);
        assertEquals("2027-07-09", entry.day.toString());
        assertEquals("15:00", entry.time);
        assertEquals("lunar-yearly", entry.repeat);
        assertEquals(List.of("每年六月初六", "下午三点"), highlighted(input, entry));
    }

    @Test
    public void highlightsOnlyTheParsedSchedule() {
        String input = "🗓 明天下午三点开会";
        Entry entry = WidgetQuickEntry.parse(input, today, selected, null);
        assertEquals("🗓 开会", entry.title);
        assertEquals(List.of("明天", "下午三点"), highlighted(input, entry));
        assertEquals("20:00", WidgetQuickEntry.parse("明晚8点家宴", today, selected, null).time);
        assertEquals(List.of(), WidgetQuickEntry.parse("整理三点建议", today, selected, null).recognized);
    }

    @Test
    public void recognizesMonthlyAndAnnualDatesWithTimes() {
        Day afterRent = Day.of(2027, 1, 16);
        Entry rent = WidgetQuickEntry.parse("每个月十五号下午三点交房租", afterRent, selected, null);
        assertEquals("交房租", rent.title);
        assertEquals("15:00", rent.time);
        assertEquals("monthly", rent.repeat);
        assertEquals("2027-02-15", rent.day.toString());
        Entry annual = WidgetQuickEntry.parse("每年公历二月二十九日复盘", afterRent, selected, null);
        assertEquals("yearly", annual.repeat);
        assertEquals("2028-02-29", annual.day.toString());
        Entry endOfMonth = WidgetQuickEntry.parse("每月３１号归档", Day.of(2027, 2, 1), selected, null);
        assertEquals("2027-03-31", endOfMonth.day.toString());
    }

    @Test
    public void usesTheSelectedDateForARepeatWithoutADate() {
        Entry entry = WidgetQuickEntry.parse("每年更新证件", today, selected, null);
        assertEquals("更新证件", entry.title);
        assertEquals(selected, entry.day);
        assertEquals("yearly", entry.repeat);
    }

    @Test(expected = WidgetQuickEntry.InvalidDate.class)
    public void rejectsImpossibleRecurringDates() {
        WidgetQuickEntry.parse("每年4月31日归档", today, selected, null);
    }

    private void check(String input, String title, String day, String time) {
        Entry entry = WidgetQuickEntry.parse(input, today, selected, null);
        assertEquals(title, entry.title);
        assertEquals(day, entry.day.toString());
        assertEquals(time, entry.time);
    }

    private List<String> highlighted(String input, Entry entry) {
        return entry.recognized.stream().map(range -> input.substring(range.start, range.end)).collect(Collectors.toList());
    }
}
