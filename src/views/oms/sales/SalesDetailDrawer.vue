<script setup lang="ts">
import { computed } from "vue";
import {
  executionStatuses,
  executionTypes,
  fulfillmentStatuses,
  salesChannels,
  salesStatuses,
  type ExecutionStatus,
  type FulfillmentOrderItem,
  type FulfillmentStatus,
  type SalesOrder
} from "@/api/omsSales";
import { formatDateTime } from "@/utils/date";

const visible = defineModel<boolean>({ default: false });
const props = defineProps<{ order?: SalesOrder }>();
defineEmits<{ refresh: [] }>();
type TagType = "primary" | "success" | "warning" | "info" | "danger";
const fulfillmentTagTypes: Record<FulfillmentStatus, TagType> = {
  PENDING: "info",
  EXECUTING: "warning",
  COMPLETED: "success",
  CANCELLED: "danger"
};
function timelineType(status: ExecutionStatus): TagType {
  if (status === "COMPLETED") return "success";
  if (status === "CANCELLED") return "danger";
  return "primary";
}
const stepIndex: Record<string, number> = {
  DRAFT: 0,
  FULFILLING: 1,
  COMPLETED: 2,
  CANCELLED: 1
};
const steps = computed(() => {
  const order = props.order;
  return {
    active: order ? (stepIndex[order.status] ?? 0) : 0,
    error: order?.status === "CANCELLED",
    items: ["草稿", "履约中", "已完成"]
  };
});
function receiverAddress(order: SalesOrder) {
  return [
    order.receiverProvince,
    order.receiverCity,
    order.receiverDistrict,
    order.receiverAddress
  ]
    .filter(Boolean)
    .join(" ");
}
function fulfillmentProgress(item: FulfillmentOrderItem) {
  return `出库 ${item.outboundQuantity}/${item.quantity} · 配送 ${item.deliveredQuantity}/${item.quantity}`;
}
</script>

<template>
  <el-drawer v-model="visible" title="销售订单详情" size="min(1100px, 95vw)">
    <template v-if="order">
      <el-steps
        :active="steps.active"
        :process-status="steps.error ? 'error' : 'process'"
        align-center
        class="order-steps"
      >
        <el-step v-for="title in steps.items" :key="title" :title="title" />
      </el-steps>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="订单号">{{
          order.salesOrderNo
        }}</el-descriptions-item>
        <el-descriptions-item label="状态">{{
          salesStatuses[order.status]
        }}</el-descriptions-item>
        <el-descriptions-item label="渠道">{{
          salesChannels[order.channel]
        }}</el-descriptions-item>
        <el-descriptions-item label="默认履约仓">{{
          order.warehouseName
        }}</el-descriptions-item>
        <el-descriptions-item label="客户"
          >{{ order.customerName }}
          {{ order.customerPhone }}</el-descriptions-item
        >
        <el-descriptions-item label="收货人"
          >{{ order.receiverName }}
          {{ order.receiverPhone }}</el-descriptions-item
        >
        <el-descriptions-item label="收货地址">{{
          receiverAddress(order)
        }}</el-descriptions-item>
        <el-descriptions-item label="期望送达">{{
          formatDateTime(order.expectDeliveryTime)
        }}</el-descriptions-item>
        <el-descriptions-item label="确认时间">{{
          formatDateTime(order.confirmedTime)
        }}</el-descriptions-item>
        <el-descriptions-item label="完成时间">{{
          formatDateTime(order.completedTime)
        }}</el-descriptions-item>
        <el-descriptions-item label="备注">{{
          order.remark || "-"
        }}</el-descriptions-item>
        <el-descriptions-item v-if="order.cancelReason" label="取消原因">{{
          order.cancelReason
        }}</el-descriptions-item>
      </el-descriptions>
      <h3 class="chain-title">商品明细</h3>
      <el-table :data="order.items" row-key="salesOrderItemId" border>
        <el-table-column prop="skuCode" label="SKU" min-width="130" />
        <el-table-column prop="goodsName" label="商品" min-width="130" />
        <el-table-column prop="unit" label="单位" width="65" />
        <el-table-column prop="quantity" label="数量" width="80" />
        <el-table-column label="履约仓" min-width="120"
          ><template #default="{ row }">{{
            row.warehouseName || order.warehouseName + "（默认）"
          }}</template></el-table-column
        >
      </el-table>
      <h3 class="chain-title">履约链路（订单 → 履约单 → 执行单）</h3>
      <el-empty
        v-if="!order.fulfillments.length"
        :description="
          order.status === 'DRAFT'
            ? '订单确认后将按仓拆分为履约单'
            : '暂无履约单'
        "
        :image-size="60"
      />
      <div v-for="fulfillment in order.fulfillments" :key="fulfillment.fulfillmentOrderId" class="fulfillment-block">
        <div class="fulfillment-head">
          <span class="fulfillment-no">{{ fulfillment.fulfillmentOrderNo }}</span>
          <span class="fulfillment-warehouse">{{ fulfillment.warehouseName }}</span>
          <el-tag :type="fulfillmentTagTypes[fulfillment.status]" size="small">{{
            fulfillmentStatuses[fulfillment.status]
          }}</el-tag>
          <span v-if="fulfillment.cancelReason" class="fulfillment-reason">{{
            fulfillment.cancelReason
          }}</span>
        </div>
        <el-table :data="fulfillment.items" border size="small">
          <el-table-column prop="skuCode" label="SKU" min-width="120" />
          <el-table-column prop="goodsName" label="商品" min-width="120" />
          <el-table-column prop="unit" label="单位" width="60" />
          <el-table-column prop="quantity" label="履约" width="70" />
          <el-table-column label="进度" min-width="180"
            ><template #default="{ row }">{{
              fulfillmentProgress(row as FulfillmentOrderItem)
            }}</template></el-table-column
          >
        </el-table>
        <div class="execution-chain">
          <el-empty
            v-if="!fulfillment.executions.length"
            description="尚未下达执行"
            :image-size="40"
          />
          <el-timeline v-else class="execution-timeline">
            <el-timeline-item
              v-for="execution in fulfillment.executions"
              :key="execution.executionOrderId"
              :type="timelineType(execution.status)"
            >
              <span class="execution-no">{{ execution.executionOrderNo }}</span>
              <el-tag size="small" class="execution-tag">{{
                executionTypes[execution.executionType]
              }}</el-tag>
              <el-tag size="small">{{
                executionStatuses[execution.status]
              }}</el-tag>
              <span class="execution-time">{{
                formatDateTime(execution.completedTime || execution.startTime || execution.createTime)
              }}</span>
              <span v-if="execution.cancelReason" class="fulfillment-reason">{{
                execution.cancelReason
              }}</span>
            </el-timeline-item>
          </el-timeline>
        </div>
      </div>
    </template>
    <template #footer
      ><el-button @click="$emit('refresh')">刷新进度</el-button
      ><el-button @click="visible = false">关闭</el-button></template
    >
  </el-drawer>
</template>

<style scoped>
.order-steps {
  margin-bottom: 24px;
}

.chain-title {
  margin: 24px 0 12px;
}

.fulfillment-block {
  margin-bottom: 20px;
  padding: 14px;
  border: 1px solid var(--el-border-color-light);
  border-radius: 6px;
}

.fulfillment-head {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-bottom: 10px;
}

.fulfillment-no {
  font-weight: 600;
}

.fulfillment-warehouse {
  color: var(--el-text-color-secondary);
}

.fulfillment-reason {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.execution-chain {
  margin-top: 10px;
}

.execution-timeline {
  padding: 4px 0 0 6px;
}

.execution-no {
  font-weight: 600;
  margin-right: 8px;
}

.execution-tag {
  margin-right: 8px;
}

.execution-time {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
