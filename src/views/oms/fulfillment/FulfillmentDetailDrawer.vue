<script setup lang="ts">
import { computed } from "vue";
import {
  executionStatuses,
  executionTypes,
  fulfillmentStatuses,
  type FulfillmentOrder,
  type FulfillmentStatus
} from "@/api/omsSales";
import { formatDateTime } from "@/utils/date";

const visible = defineModel<boolean>({ default: false });
const props = defineProps<{ order?: FulfillmentOrder }>();
const fulfillmentTagTypes: Record<FulfillmentStatus, string> = {
  PENDING: "info",
  EXECUTING: "warning",
  COMPLETED: "success",
  CANCELLED: "danger"
};
const stepIndex: Record<string, number> = {
  PENDING: 0,
  EXECUTING: 1,
  COMPLETED: 2,
  CANCELLED: 1
};
const steps = computed(() => {
  const order = props.order;
  return {
    active: order ? (stepIndex[order.status] ?? 0) : 0,
    error: order?.status === "CANCELLED",
    items: ["待执行", "执行中", "已完成"]
  };
});
</script>

<template>
  <el-drawer v-model="visible" title="履约单详情" size="min(900px, 95vw)">
    <template v-if="order">
      <el-steps
        :active="steps.active"
        :process-status="steps.error ? 'error' : 'process'"
        align-center
        class="drawer-steps"
      >
        <el-step v-for="title in steps.items" :key="title" :title="title" />
      </el-steps>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="履约单号">{{
          order.fulfillmentOrderNo
        }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{
          fulfillmentStatuses[order.status]
        }}</el-descriptions-item>
        <el-descriptions-item label="销售订单">{{
          order.salesOrderNo
        }}</el-descriptions-item>
        <el-descriptions-item label="履约仓">{{
          order.warehouseName
        }}</el-descriptions-item>
        <el-descriptions-item label="下达时间">{{
          formatDateTime(order.dispatchedTime)
        }}</el-descriptions-item>
        <el-descriptions-item label="完成时间">{{
          formatDateTime(order.completedTime)
        }}</el-descriptions-item>
        <el-descriptions-item v-if="order.cancelReason" label="取消原因">{{
          order.cancelReason
        }}</el-descriptions-item>
      </el-descriptions>
      <h3 class="section">履约明细</h3>
      <el-table :data="order.items" border>
        <el-table-column prop="skuCode" label="SKU" min-width="130" />
        <el-table-column prop="goodsName" label="商品" min-width="130" />
        <el-table-column prop="unit" label="单位" width="65" />
        <el-table-column prop="quantity" label="履约数量" width="90" />
        <el-table-column prop="outboundQuantity" label="已出库" width="90" />
        <el-table-column prop="deliveredQuantity" label="已配送" width="90" />
      </el-table>
      <h3 class="section">执行单据</h3>
      <el-empty
        v-if="!order.executions.length"
        description="尚未下达执行"
        :image-size="60"
      />
      <el-timeline v-else class="execution-timeline">
        <el-timeline-item
          v-for="execution in order.executions"
          :key="execution.executionOrderId"
          :type="
            execution.status === 'COMPLETED'
              ? 'success'
              : execution.status === 'CANCELLED'
                ? 'danger'
                : 'primary'
          "
        >
          <div class="execution-head">
            <span class="execution-no">{{ execution.executionOrderNo }}</span>
            <el-tag size="small" class="execution-tag">{{
              executionTypes[execution.executionType]
            }}</el-tag>
            <el-tag size="small">{{
              executionStatuses[execution.status]
            }}</el-tag>
          </div>
          <p class="execution-meta">
            创建 {{ formatDateTime(execution.createTime) }} · 开始
            {{ formatDateTime(execution.startTime) }} · 完成
            {{ formatDateTime(execution.completedTime) }}
          </p>
          <p v-if="execution.cancelReason" class="execution-meta">
            取消原因：{{ execution.cancelReason }}
          </p>
          <el-table :data="execution.items" border size="small">
            <el-table-column prop="skuCode" label="SKU" min-width="120" />
            <el-table-column prop="goodsName" label="商品" min-width="120" />
            <el-table-column prop="unit" label="单位" width="60" />
            <el-table-column prop="quantity" label="执行数量" width="90" />
          </el-table>
        </el-timeline-item>
      </el-timeline>
    </template>
    <template #footer
      ><el-button @click="visible = false">关闭</el-button></template
    >
  </el-drawer>
</template>

<style scoped>
.drawer-steps {
  margin-bottom: 24px;
}

.section {
  margin: 24px 0 12px;
}

.execution-timeline {
  padding: 4px 0 0 6px;
}

.execution-head {
  display: flex;
  gap: 8px;
  align-items: center;
}

.execution-no {
  font-weight: 600;
}

.execution-tag {
  margin-right: 4px;
}

.execution-meta {
  margin: 6px 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
