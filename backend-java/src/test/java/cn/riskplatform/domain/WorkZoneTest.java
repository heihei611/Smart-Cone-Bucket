package cn.riskplatform.domain;

import static cn.riskplatform.common.Json.*;
import static org.junit.jupiter.api.Assertions.*;

import cn.riskplatform.common.ApiException;
import java.util.List;
import org.junit.jupiter.api.Test;

class WorkZoneTest {
    @Test
    void optionalOrderedLine() {
        assertNull(EventService.workZone(null));
        var line = map("type", "LineString", "coordinates", List.of(List.of(106.5, 29.5), List.of(106.51, 29.52)));
        assertEquals(line, parse(EventService.workZone(line)));
    }

    @Test
    void rejectsMalformedGeometry() {
        for (String coords : List.of("[]", "[[1,2]]", "[[1,2],[1,2]]", "[[181,1],[1,2]]",
                "[[1,91],[1,2]]", "[[1,2,3],[4,5]]", "[[true,2],[3,4]]",
                "[[0,1]," + "[1,2],[3,4],".repeat(64) + "[0,2]]")) {
            assertThrows(ApiException.class, () -> EventService.workZone(
                    map("type", "LineString", "coordinates", parse(coords))));
        }
        assertThrows(ApiException.class, () -> EventService.workZone(map("type", "Point")));
    }
}
