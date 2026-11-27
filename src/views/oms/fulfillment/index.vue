<script setup lang="ts">
import { ref, reactive, shallowRef } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  fulfillmentApi,
  fulfillmentStatuses,
  type FulfillmentOrder,
  type FulfillmentStatus
} from "@/api/omsSales";
import { warehouseApi, type Warehouse } from "@/api/wms";
import { formatDateTime } from "@/utils/date";
import FulfillmentDetailDrawer from "./FulfillmentDetailDrawer.vue";

const query = reactive({
  fulfillmentOrderNo: "",
  salesOrderNo: "",
  status: undefined as FulfillmentStatus | undefined,
  warehouseId: undefined as string | undefined,
  pageNum: 1,
  pageSize: 20
});
const records = ref<FulfillmentOrder[]>([]);
const total = shallowRef(0);
const loading = shallowRef(false);
const acting = shallowRef("");
const showing = shallowRef(false);
const selected = ref<FulfillmentOrder>();
const warehouses = ref<Warehouse[]>([]);
const statCards = ref<{
  status: FulfillmentStatus;
  label: string;
  count: number;
}[]>([]);
const statStatuses: FulfillmentStatus[] = [
  "PENDING",
  "EXECUTING",
  "COMPLETED",
  "CANCELLED"
];
let requestVersion = 0;
async function load(reset = false) {
  if (reset) query.pageNum = 1;
  const current = ++requestVersion;
  loading.value = true;
  try {
    const page = await fulfillmentApi.page({ ...query });
    if (current === requestVersion) {
      records.value = page.records;
      total.value = Number(page.total);
    }
  } catch (error) {
    if (current === requestVersion)
      ElMessage.error(error instanceof Error ? error.message : "履约单加载失败");
  } finally {
    if (current === requestVersion) loading.value = false;
  }
}
async function loadStats() {
  const counts = await Promise.all(
    statStatuses.map(async status => {
      try {
        const page = await fulfillmentApi.page({
          status,
          pageNum: 1,
          pageSize: 1
        });
        return {
          status,
          label: fulfillmentStatuses[status],
          count: Number(page.total)
        };
      } catch {
        return { status, label: fulfillmentStatuses[status], count: 0 };
      }
    })
  );
  statCards.value = counts;
}
async function loadWarehouses() {
  try {
    warehouses.value = (
      await warehouseApi.page({ status: 0, pageNum: 1, pageSize: 100 })
    ).records;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "仓库加载失败");
  }
}
function pickStatus(status: FulfillmentStatus | undefined) {
  query.status = query.status === status ? undefined : status;
  void load(true);
}
function reset() {
  query.fulfillmentOrderNo = "";
  query.salesOrderNo = "";
  query.status = undefined;
  query.warehouseId = undefined;
  void load(true);
}
async function open(order: FulfillmentOrder) {
  try {
    selected.value = await fulfillmentApi.detail(order.fulfillmentOrderId);
    showing.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "详情加载失败");
  }
}
async function dispatch(order: FulfillmentOrder) {
  try {
    await ElMessageBox.confirm(
      "下达后将生成执行单；出库未完成的履约单生成出库执行，已出库的生成配送执行。",
      "下达执行",
      { type: "warning" }
    );
    acting.value = order.fulfillmentOrderId;
    await fulfillmentApi.dispatch(order);
    ElMessage.success("已下达执行");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
async function cancel(order: FulfillmentOrder) {
  try {
    const result = await ElMessageBox.prompt(
      "取消后订单缺口可重新拆单，请输入取消原因",
      "取消履约单",
      {
        inputValidator: value => Boolean(value?.trim()) || "请填写取消原因",
        inputType: "textarea"
      }
    );
    acting.value = order.fulfillmentOrderId;
    await fulfillmentApi.cancel(order, result.value.trim());
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
function progress(order: FulfillmentOrder) {
  let quantity = 0;
  let outbound = 0;
  let delivered = 0;
  for (const item of order.items) {
    quantity += item.quantity;
    outbound += item.outboundQuantity;
    delivered += item.deliveredQuantity;
  }
  return `出库 ${outbound}/${quantity} · 配送 ${delivered}/${quantity}`;
}
const statusTagTypes: Record<
  FulfillmentStatus,
  "primary" | "success" | "warning" | "info" | "danger"
> = {
  PENDING: "info",
  EXECUTING: "warning",
  COMPLETED: "success",
  CANCELLED: "danger"
};
void load(true);
void loadStats();
void loadWarehouses();
</script>

<template>
  <div class="main">
    <div class="stats">
      <div
        v-for="card in statCards"
        :key="card.status"
        class="stat-card"
        :class="{ active: query.status === card.status }"
        @click="pickStatus(card.status)"
      >
        <p class="stat-label">{{ card.label }}</p>
        <p class="stat-count">{{ card.count }}</p>
      </div>
    </div>
    <el-card shadow="never">
      <template #header><span>履约单（按仓拆分的履行计划）</span></template>
      <el-form inline @submit.prevent="load(true)">
        <el-form-item label="履约单号"
          ><el-input
            v-model="query.fulfillmentOrderNo"
            clearable
            maxlength="64"
        /></el-form-item>
        <el-form-item label="销售单号"
          ><el-input v-model="query.salesOrderNo" clearable maxlength="64"
        /></el-form-item>
        <el-form-item label="状态"
          ><el-select v-model="query.status" clearable style="width: 130px"
            ><el-option
              v-for="(label, value) in fulfillmentStatuses"
              :key="value"
              :value="value"
              :label="label" /></el-select
        ></el-form-item>
        <el-form-item label="履约仓"
          ><el-select
            v-model="query.warehouseId"
            clearable
            filterable
            style="width: 180px"
            ><el-option
              v-for="warehouse in warehouses"
              :key="warehouse.id"
              :value="String(warehouse.id)"
              :label="warehouse.name" /></el-select
        ></el-form-item>
        <el-button native-type="submit" type="primary">查询</el-button>
        <el-button @click="reset">重置</el-button>
      </el-form>
      <el-table
        v-loading="loading"
        :data="records"
        row-key="fulfillmentOrderId"
      >
        <el-table-column label="履约单号" min-width="200"
          ><template #default="{ row }"
            ><span class="order-no">{{
              (row as FulfillmentOrder).fulfillmentOrderNo
            }}</span
            ><br /><el-tag
              :type="statusTagTypes[(row as FulfillmentOrder).status]"
              size="small"
              >{{
                fulfillmentStatuses[(row as FulfillmentOrder).status]
              }}</el-tag
            ></template
          ></el-table-column
        >
        <el-table-column label="销售订单" min-width="150"
          ><template #default="{ row }">{{
            (row as FulfillmentOrder).salesOrderNo
          }}</template></el-table-column
        >
        <el-table-column label="履约仓" min-width="110"
          ><template #default="{ row }">{{
            (row as FulfillmentOrder).warehouseName
          }}</template></el-table-column
        >
        <el-table-column label="履约进度" min-width="180"
          ><template #default="{ row }">{{
            progress(row as FulfillmentOrder)
          }}</template></el-table-column
        >
        <el-table-column label="下达时间" width="170"
          ><template #default="{ row }">{{
            formatDateTime((row as FulfillmentOrder).dispatchedTime)
          }}</template></el-table-column
        >
        <el-table-column label="完成时间" width="170"
          ><template #default="{ row }">{{
            formatDateTime((row as FulfillmentOrder).completedTime)
          }}</template></el-table-column
        >
        <el-table-column label="操作" width="170" fixed="right"
          ><template #default="{ row }">
            <el-button link type="primary" @click="open(row as FulfillmentOrder)"
              >详情</el-button
            >
            <el-button
              v-if="(row as FulfillmentOrder).status === 'PENDING'"
              link
              type="primary"
              :disabled="Boolean(acting)"
              @click="dispatch(row as FulfillmentOrder)"
              >下达执行</el-button
            >
            <el-button
              v-if="(row as FulfillmentOrder).status === 'PENDING'"
              link
              type="danger"
              :disabled="Boolean(acting)"
              @click="cancel(row as FulfillmentOrder)"
              >取消</el-button
            >
          </template></el-table-column
        >
      </el-table>
      <el-pagination
        v-model:current-page="query.pageNum"
        :page-size="query.pageSize"
        :total="total"
        layout="total, prev, pager, next"
        @current-change="load()"
      />
    </el-card>
    <FulfillmentDetailDrawer v-model="showing" :order="selected" />
  </div>
</template>

<style scoped>
.stats {
  display: flex;
  gap: 16px;
  margin-bottom: 16px;
}

.stat-card {
  flex: 1;
  padding: 16px 20px;
  cursor: pointer;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  transition: border-color 0.2s;
}

.stat-card.active {
  border-color: var(--el-color-primary);
}

.stat-label {
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.stat-count {
  margin: 6px 0 0;
  font-size: 24px;
  font-weight: 600;
}

.order-no {
  font-weight: 600;
}
</style>
