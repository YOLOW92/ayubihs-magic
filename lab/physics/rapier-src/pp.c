#define _GNU_SOURCE
#include <pthread.h>
#include <sched.h>
#include <stdatomic.h>
#include <stdio.h>
#include <time.h>
_Alignas(128) atomic_int f; int A,B; enum{N=20000};
static void pin(int c){cpu_set_t s;CPU_ZERO(&s);CPU_SET(c,&s);pthread_setaffinity_np(pthread_self(),sizeof s,&s);}
static double now(){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec*1e9+t.tv_nsec;}
void*w(void*p){pin(B);for(int i=0;i<N;i++){while(atomic_load(&f)!=2*i+1)__builtin_ia32_pause();atomic_store(&f,2*i+2);}return 0;}
int main(){for(A=0;A<16;A++){for(B=0;B<16;B++){if(A==B){printf("   . ");continue;}double best=1e18;for(int r=0;r<3;r++){f=0;pthread_t t;pthread_create(&t,0,w,0);pin(A);double a=now();for(int i=0;i<N;i++){atomic_store(&f,2*i+1);while(atomic_load(&f)!=2*i+2)__builtin_ia32_pause();}double d=(now()-a)/N/2;if(d<best)best=d;pthread_join(t,0);}printf("%4.0f ",best);}printf("\n");}}
