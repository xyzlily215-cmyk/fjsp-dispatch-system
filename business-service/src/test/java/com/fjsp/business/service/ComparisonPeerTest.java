package com.fjsp.business.service;

import com.fjsp.business.entity.ScheduleTask;
import com.fjsp.business.repository.ScheduleTaskRepository;
import org.junit.jupiter.api.Test;

import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.Mockito.*;

class ComparisonPeerTest {
    @Test
    void matchesUnfinishedOppositeTaskByEventAndOriginalPlan() {
        ScheduleTaskRepository repo = mock(ScheduleTaskRepository.class);
        ScheduleTask current = new ScheduleTask();
        current.setMode("LOCAL_RESCHEDULE");
        current.setEventId("event");
        current.setOldPlanVersionId("original");
        ScheduleTask peer = new ScheduleTask();
        peer.setStatus("RUNNING");
        when(repo.findById("local")).thenReturn(Optional.of(current));
        when(repo.findFirstByEventIdAndOldPlanVersionIdAndModeOrderByCreatedAtDescIdDesc("event", "original", "FULL_RESCHEDULE"))
                .thenReturn(Optional.of(peer));
        assertEquals("RUNNING", new ScheduleTaskQueryService(repo).comparisonPeer("local").get(0).status());
    }
}
