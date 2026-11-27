<script setup lang="ts">
import { ref, reactive, shallowRef } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import {
  salesApi,
  salesChannels,
  salesStatuses,
  type SalesChannel,
  type SalesOrder,
  type SalesStatus
} from "@/api/omsSales";
import { warehouseApi, type Warehouse } from "@/api/wms";
import { formatDateTime } from "@/utils/date";
import SalesEditDrawer from "./SalesEditDrawer.vue";
import SalesDetailDrawer from "./SalesDetailDrawer.vue";

const query = reactive({
  salesOrderNo: "",
  status: undefined as SalesStatus | undefined,
  channel: undefined as SalesChannel | undefined,
  warehouseId: undefined as string | undefined,
  pageNum: 1,
  pageSize: 20
});
const records = ref<SalesOrder[]>([]);
const total = shallowRef(0);
const loading = shallowRef(false);
const acting = shallowRef("");
const editing = shallowRef(false);
const showing = shallowRef(false);
const selected = ref<SalesOrder>();
const warehouses = ref<Warehouse[]>([]);
const statCards = ref<{ status: SalesStatus; label: string; count: number }[]>(
  []
);
const statStatuses: SalesStatus[] = [
  "DRAFT",
  "FULFILLING",
  "COMPLETED",
  "CANCELLED"
];
let requestVersion = 0;
async function load(reset = false) {
  if (reset) query.pageNum = 1;
  const current = ++requestVersion;
  loading.value = true;
  try {
    const page = await salesApi.page({ ...query });
    if (current === requestVersion) {
      records.value = page.records;
      total.value = Number(page.total);
    }
  } catch (error) {
    if (current === requestVersion)
      ElMessage.error(error instanceof Error ? error.message : "销售订单加载失败");
  } finally {
    if (current === requestVersion) loading.value = false;
  }
}
async function loadStats() {
  const counts = await Promise.all(
    statStatuses.map(async status => {
      try {
        const page = await salesApi.page({
          status,
          pageNum: 1,
          pageSize: 1
        });
        return {
          status,
          label: salesStatuses[status],
          count: Number(page.total)
        };
      } catch {
        return { status, label: salesStatuses[status], count: 0 };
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
function pickStatus(status: SalesStatus | undefined) {
  query.status = query.status === status ? undefined : status;
  void load(true);
}
function reset() {
  query.salesOrderNo = "";
  query.status = undefined;
  query.channel = undefined;
  query.warehouseId = undefined;
  void load(true);
}
async function open(order: SalesOrder, edit = false) {
  try {
    selected.value = await salesApi.detail(order.salesOrderId);
    if (edit) editing.value = true;
    else showing.value = true;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "详情加载失败");
  }
}
function create() {
  selected.value = undefined;
  editing.value = true;
}
async function confirmOrder(order: SalesOrder) {
  try {
    await ElMessageBox.confirm(
      "确认后将按行履约仓拆分为履约单，明细不可再修改。",
      "确认销售订单",
      { type: "warning" }
    );
    acting.value = order.salesOrderId;
    await salesApi.confirm(order);
    ElMessage.success("订单已确认，履约单已按仓拆分生成");
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
async function cancel(order: SalesOrder) {
  try {
    const result = await ElMessageBox.prompt("请输入取消原因", "取消草稿", {
      inputValidator: value => Boolean(value?.trim()) || "请填写取消原因",
      inputType: "textarea"
    });
    acting.value = order.salesOrderId;
    await salesApi.cancel(order, result.value.trim());
    await Promise.all([load(), loadStats()]);
  } catch (error) {
    if (error instanceof Error) ElMessage.error(error.message);
  } finally {
    acting.value = "";
  }
}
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
const statusTagTypes: Record<
  SalesStatus,
  "primary" | "success" | "warning" | "info" | "danger"
> = {
  DRAFT: "info",
  FULFILLING: "warning",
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
      <template #header
        ><div class="header">
          <span>销售订单</span
          ><el-button type="primary" @click="create">新建销售订单</el-button>
        </div></template
      >
      <el-form inline @submit.prevent="load(true)">
        <el-form-item label="单号"
          ><el-input v-model="query.salesOrderNo" clearable maxlength="64"
        /></el-form-item>
        <el-form-item label="状态"
          ><el-select v-model="query.status" clearable style="width: 130px"
            ><el-option
              v-for="(label, value) in salesStatuses"
              :key="value"
              :value="value"
              :label="label" /></el-select
        ></el-form-item>
        <el-form-item label="渠道"
          ><el-select v-model="query.channel" clearable style="width: 130px"
            ><el-option
              v-for="(label, value) in salesChannels"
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
      <el-table v-loading="loading" :data="records" row-key="salesOrderId">
        <el-table-column label="订单号" min-width="190"
          ><template #default="{ row }"
            ><span class="order-no">{{
              (row as SalesOrder).salesOrderNo
            }}</span
            ><br /><el-tag
              :type="statusTagTypes[(row as SalesOrder).status]"
              size="small"
              >{{ salesStatuses[(row as SalesOrder).status] }}</el-tag
            ></template
          ></el-table-column
        >
        <el-table-column label="客户" min-width="130"
          ><template #default="{ row }">
            <p class="route-line">{{ (row as SalesOrder).customerName }}</p>
            <p class="route-contact">
              {{ (row as SalesOrder).customerPhone }}
            </p>
          </template></el-table-column
        >
        <el-table-column label="收货信息" min-width="230"
          ><template #default="{ row }">
            <p class="route-line">{{ receiverAddress(row as SalesOrder) }}</p>
            <p class="route-contact">
              {{ (row as SalesOrder).receiverName }}
              {{ (row as SalesOrder).receiverPhone }}
            </p>
          </template></el-table-column
        >
        <el-table-column label="默认履约仓" min-width="110"
          ><template #default="{ row }">{{
            (row as SalesOrder).warehouseName
          }}</template></el-table-column
        >
        <el-table-column label="商品" min-width="130"
          ><template #default="{ row }">
            <p class="route-line">
              {{ (row as SalesOrder).items.length }} 行
            </p>
            <p class="route-contact">
              共
              {{
                (row as SalesOrder).items.reduce(
                  (sum, item) => sum + item.quantity,
                  0
                )
              }}
              件
            </p>
          </template></el-table-column
        >
        <el-table-column label="期望送达" width="170"
          ><template #default="{ row }">{{
            formatDateTime((row as SalesOrder).expectDeliveryTime)
          }}</template></el-table-column
        >
        <el-table-column label="创建时间" width="170"
          ><template #default="{ row }">{{
            formatDateTime((row as SalesOrder).createTime)
          }}</template></el-table-column
        >
        <el-table-column label="操作" width="200" fixed="right"
          ><template #default="{ row }">
            <el-button link type="primary" @click="open(row as SalesOrder)"
              >详情</el-button
            >
            <template v-if="(row as SalesOrder).status === 'DRAFT'">
              <el-button
                link
                type="primary"
                @click="open(row as SalesOrder, true)"
                >编辑</el-button
              >
              <el-button
                link
                type="primary"
                :disabled="Boolean(acting)"
                @click="confirmOrder(row as SalesOrder)"
                >确认拆单</el-button
              >
              <el-button
                link
                type="danger"
                :disabled="Boolean(acting)"
                @click="cancel(row as SalesOrder)"
                >取消</el-button
              >
            </template>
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
    <SalesEditDrawer
      v-model="editing"
      :order="selected"
      @saved="
        () => {
          load(true);
          loadStats();
        }
      "
    />
    <SalesDetailDrawer v-model="showing" :order="selected" @refresh="selected && open(selected)" />
  </div>
</template>

<style scoped>
.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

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

.route-line {
  margin: 0;
  line-height: 1.6;
}

.route-contact {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
