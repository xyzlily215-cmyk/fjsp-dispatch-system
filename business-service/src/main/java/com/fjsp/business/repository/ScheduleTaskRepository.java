package com.fjsp.business.repository;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

import com.fjsp.business.entity.ScheduleTask;
import com.fjsp.business.entity.TaskStatus;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ScheduleTaskRepository extends JpaRepository<ScheduleTask, String> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select t from ScheduleTask t where t.id = :id")
    Optional<ScheduleTask> findByIdForUpdate(@Param("id") String id);

    Optional<ScheduleTask> findByTaskCode(String taskCode);

    @Query("select t.id from ScheduleTask t where t.taskCode = :taskCode")
    Optional<String> findIdByTaskCode(@Param("taskCode") String taskCode);

    Optional<ScheduleTask> findByFingerprint(String fingerprint);

    Optional<ScheduleTask> findByFingerprintAndStatusIn(String fingerprint, Collection<String> statuses);

    List<ScheduleTask> findByStatus(String status);

    long countByStatus(String status);

    long countByStatusIn(Collection<String> statuses);

    @Query("select min(t.createdAt) from ScheduleTask t where t.status = 'PENDING'")
    Optional<OffsetDateTime> oldestPendingCreatedAt();

    @Query("select min(t.nextRetryAt) from ScheduleTask t"
            + " where t.status = 'RETRY_WAIT' and t.nextRetryAt <= :now")
    Optional<OffsetDateTime> oldestDueRetryAt(@Param("now") OffsetDateTime now);

    List<ScheduleTask> findByStatusAndTimeoutAtBefore(String status, OffsetDateTime now);

    List<ScheduleTask> findByStatusAndNextRetryAtLessThanEqual(String status, OffsetDateTime now);

    Optional<ScheduleTask> findFirstByEventIdAndOldPlanVersionIdAndModeOrderByCreatedAtDescIdDesc(
            String eventId, String oldPlanVersionId, String mode);

    List<ScheduleTask> findByEventId(String eventId);

    List<ScheduleTask> findAllByOrderByCreatedAtDesc(Pageable pageable);

    /** 看板异常聚合：最近的不可行任务（F-01）。 */
    List<ScheduleTask> findTop20ByStatusOrderByCreatedAtDesc(String status);

    Page<ScheduleTask> findAllBy(Pageable pageable);

    /**
     * 原子状态机迁移 PENDING/RETRY_WAIT → RUNNING：影响行数 0 表示任务已被取消或已被其他
     * 派发线程抢占，调用方必须放弃本次执行，防止取消后复活与重复派发。
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    // 注解值必须是编译期常量，JPQL 中保留字面量，取值与 TaskStatus 枚举一致
    @Query("update ScheduleTask t set t.status = 'RUNNING', t.progress = 10,"
            + " t.startedAt = :startedAt, t.nextRetryAt = null, t.timeoutAt = :timeoutAt"
            + " where t.id = :id and t.status in ('PENDING', 'RETRY_WAIT')")
    int markRunningIfDispatchable(@Param("id") String id,
                                  @Param("startedAt") OffsetDateTime startedAt,
                                  @Param("timeoutAt") OffsetDateTime timeoutAt);
}
