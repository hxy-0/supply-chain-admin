<script setup lang="ts">
import { ref, reactive, shallowRef } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  executionApi,
  executionStatuses,
  executionTypes,
  type ExecutionOrder,
  type ExecutionStatus,
  type ExecutionType
} from "@/api/omsSales";
import { formatDateTime } from "@/utils/date";

const query = reactive({
  executionOrderNo: "",
  salesOrderNo: "",
  fulfillmentOrderNo: "",
  executionType: undefined as ExecutionType | undefined,
  status: undefined as ExecutionStatus | undefined,
  pageNum: 1,
  pageSize: 20
});
const records = ref<ExecutionOrder[]>([]);
const total = shallowRef(0);
const loading = shallowRef(false);
const acting = shallowRef("");
const statCards = ref<{
  status: ExecutionStatus;
  label: string;
  count: number;
}[]>([]);
const statStatuses: ExecutionStatus[] = [
  "CREATED",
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
    const page = await executionApi.page({ ...query });
    if (current === requestVersion) {
      records.value = page.records;
      total.value = Number(page.total);
    }
  } catch (error) {
    if (current === requestVersion)
      ElMessage.error(error instanceof Error ? error.message : "执行单加载失败");
  } finally {
    if (current === requestVersion) loading.value = false;
  }
}
async function loadStats() {
  const counts = await Promise.all(
    statStatuses.map(async status => {
      try {
        const page = await executionApi.page({
          status,
          pageNum: 1,
          pageSize: 1
        });
        return {
          status,
          label: executionStatuses[status],
          count: Number(page.total)
        };
      } catch {
        return { status, label: executionStatuses[status], count: 0 };
      }
    })
  );
  statCards.value = counts;
}
function pickStatus(status: ExecutionStatus | undefined) {
  query.status = query.status === status ? undefined : status;
  void load(true);
}
function reset() {
  query.executionOrderNo = "";
  query.salesOrderNo = "";
  query.fulfillmentOrderNo = "";
  query.executionType = undefined;
  query.status = undefined;
  void load(true);
}
async function start(order: ExecutionOrder) {
  try {
    acting.value = order.executionOrderId;
    await executionApi.start(order);
    ElMessage.success("执行已开始");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
async function complete(order: ExecutionOrder) {
  try {
    await ElMessageBox.confirm(
      order.executionType === "OUTBOUND"
        ? "出库回执后将累计履约出库数量，并自动生成配送执行单。"
        : "配送回执后将累计履约配送数量，全部送达时履约单与销售订单完结。",
      "完成回执",
      { type: "warning" }
    );
    acting.value = order.executionOrderId;
    await executionApi.complete(order);
    ElMessage.success("回执完成，履约进度已更新");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
async function cancel(order: ExecutionOrder) {
  try {
    const result = await ElMessageBox.prompt(
      "取消后履约单回到待执行，可重新下达执行",
      "取消执行单",
      {
        inputValidator: value => Boolean(value?.trim()) || "请填写取消原因",
        inputType: "textarea"
      }
    );
    acting.value = order.executionOrderId;
    await executionApi.cancel(order, result.value.trim());
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
const statusTagTypes: Record<
  ExecutionStatus,
  "primary" | "success" | "warning" | "info" | "danger"
> = {
  CREATED: "info",
  EXECUTING: "warning",
  COMPLETED: "success",
  CANCELLED: "danger"
};
const typeTagTypes: Record<ExecutionType, "primary" | "warning"> = {
  OUTBOUND: "warning",
  DELIVERY: "primary"
};
void load(true);
void loadStats();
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
      <template #header
        ><span>执行单（出库 / 配送执行凭证）</span></template
      >
      <el-form inline @submit.prevent="load(true)">
        <el-form-item label="执行单号"
          ><el-input
            v-model="query.executionOrderNo"
            clearable
            maxlength="64"
        /></el-form-item>
        <el-form-item label="销售单号"
          ><el-input v-model="query.salesOrderNo" clearable maxlength="64"
        /></el-form-item>
        <el-form-item label="履约单号"
          ><el-input
            v-model="query.fulfillmentOrderNo"
            clearable
            maxlength="64"
        /></el-form-item>
        <el-form-item label="类型"
          ><el-select v-model="query.executionType" clearable style="width: 130px"
            ><el-option
              v-for="(label, value) in executionTypes"
              :key="value"
              :value="value"
              :label="label" /></el-select
        ></el-form-item>
        <el-form-item label="状态"
          ><el-select v-model="query.status" clearable style="width: 130px"
            ><el-option
              v-for="(label, value) in executionStatuses"
              :key="value"
              :value="value"
              :label="label" /></el-select
        ></el-form-item>
        <el-button native-type="submit" type="primary">查询</el-button>
        <el-button @click="reset">重置</el-button>
      </el-form>
      <el-table v-loading="loading" :data="records" row-key="executionOrderId">
        <el-table-column type="expand">
          <template #default="{ row }">
            <el-table
              :data="(row as ExecutionOrder).items"
              border
              size="small"
              class="expand-table"
            >
              <el-table-column prop="skuCode" label="SKU" min-width="130" />
              <el-table-column prop="goodsName" label="商品" min-width="150" />
              <el-table-column prop="specText" label="规格" min-width="120" />
              <el-table-column prop="unit" label="单位" width="70" />
              <el-table-column prop="quantity" label="执行数量" width="90" />
            </el-table>
          </template>
        </el-table-column>
        <el-table-column label="执行单号" min-width="200"
          ><template #default="{ row }"
            ><span class="order-no">{{
              (row as ExecutionOrder).executionOrderNo
            }}</span
            ><br /><el-tag
              :type="typeTagTypes[(row as ExecutionOrder).executionType]"
              size="small"
              class="type-tag"
              >{{
                executionTypes[(row as ExecutionOrder).executionType]
              }}</el-tag
            ><el-tag
              :type="statusTagTypes[(row as ExecutionOrder).status]"
              size="small"
              >{{
                executionStatuses[(row as ExecutionOrder).status]
              }}</el-tag
            ></template
          ></el-table-column
        >
        <el-table-column label="履约单 / 销售订单" min-width="200"
          ><template #default="{ row }">
            <p class="link-line">
              {{ (row as ExecutionOrder).fulfillmentOrderNo }}
            </p>
            <p class="link-sub">
              {{ (row as ExecutionOrder).salesOrderNo }}
            </p>
          </template></el-table-column
        >
        <el-table-column label="商品" width="80"
          ><template #default="{ row }">{{
            (row as ExecutionOrder).items.length
          }}行</template></el-table-column
        >
        <el-table-column label="开始时间" width="170"
          ><template #default="{ row }">{{
            formatDateTime((row as ExecutionOrder).startTime)
          }}</template></el-table-column
        >
        <el-table-column label="完成时间" width="170"
          ><template #default="{ row }">{{
            formatDateTime((row as ExecutionOrder).completedTime)
          }}</template></el-table-column
        >
        <el-table-column label="操作" width="170" fixed="right"
          ><template #default="{ row }">
            <el-button
              v-if="(row as ExecutionOrder).status === 'CREATED'"
              link
              type="primary"
              :disabled="Boolean(acting)"
              @click="start(row as ExecutionOrder)"
              >开始执行</el-button
            >
            <el-button
              v-if="(row as ExecutionOrder).status === 'EXECUTING'"
              link
              type="success"
              :disabled="Boolean(acting)"
              @click="complete(row as ExecutionOrder)"
              >完成回执</el-button
            >
            <el-button
              v-if="(row as ExecutionOrder).status === 'CREATED'"
              link
              type="danger"
              :disabled="Boolean(acting)"
              @click="cancel(row as ExecutionOrder)"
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

.type-tag {
  margin-right: 6px;
}

.expand-table {
  margin: 8px 12px;
  width: auto;
}

.link-line {
  margin: 0;
  line-height: 1.6;
}

.link-sub {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
