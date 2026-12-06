-- exactness of power(2,e) e in 0..971, power(5,k) k in 1..1074 : compare with repeated multiplication
with recursive p2(e, v) as (select 0, 1::numeric union all select e+1, v*2 from p2 where e < 971)
select count(*) filter (where power(2::numeric, e) <> v) as p2_bad, count(*) from p2;
with recursive p5(k, v) as (select 1, 5::numeric union all select k+1, v*5 from p5 where k < 1074)
select count(*) filter (where power(5::numeric, k) <> v) as p5_bad, count(*) from p5;
with recursive p5(k, v) as (select 1, 5::numeric union all select k+1, v*5 from p5 where k < 1074)
select count(*) filter (where (v * ('1e-' || k)::numeric) * power(2::numeric,k) <> 1) as half_bad from p5;
-- numeric->float8 half-way cases
select (1 + power(2::numeric,-53)) is not null;
with recursive p5(k, v) as (select 1, 5::numeric union all select k+1, v*5 from p5 where k < 1074),
h as (select v * ('1e-' || k)::numeric as x, k from p5)
select float8send((1 + (select x from h where k=53))::float8) = float8send(1::float8) as tie_to_even_down,
       float8send((1 + 3*(select x from h where k=53))::float8) = float8send((1 + 4*(select x from h where k=53))::float8) as tie_to_even_up,
       float8send((1 + (select x from h where k=53) + (select x from h where k=1000))::float8) = float8send((1+2*(select x from h where k=53))::float8) as above_half_up,
       (select x from h where k=1074)::float8 > 0 as min_subnormal_nonzero;
